import { db } from '../db';
import type { AuthenticatedUser } from '../types';
import { selfRecordCteFor } from '../academic/reads';

export type MyNotificationsResult = {
  rows: any[];
  unread: number;
  total: number;
};

const CACHE_TTL_MS = 25_000;
const myNotificationsCache = new Map<
  string,
  { data: MyNotificationsResult; expiresAt: number; scope: string; revision: number }
>();

export function invalidateMyNotificationsCache(userId?: number) {
  if (userId != null) {
    const prefix = `${userId}:`;
    for (const key of myNotificationsCache.keys()) {
      if (key.startsWith(prefix)) myNotificationsCache.delete(key);
    }
  } else {
    myNotificationsCache.clear();
  }
}

/**
 * Single-query notification feed using SQL academic permission filtering
 * (reusing `selfRecordCteFor` from reads.ts — zero `snapshot()` or `hydrateLegacy()` calls,
 * and never scanning unrelated enrollments even for admin accounts)
 * and index-seeking separated recipient branches.
 */
export async function myNotifications(
  user: AuthenticatedUser,
  requestedLimit = 100,
): Promise<MyNotificationsResult> {
  const limit = Math.min(100, Math.max(1, Math.floor(Number(requestedLimit) || 100)));
  const now = Date.now();
  const revision = Number(
    (await db.execute('SELECT revision FROM academic_meta WHERE id=1')).rows[0]?.revision || 0,
  );
  const email = String(user.email || '').trim().toLowerCase();
  const personalEmail = String(user.personal_email || '').trim().toLowerCase();
  const role = String(user.role || 'student').toLowerCase();
  const scope = JSON.stringify([role, email, personalEmail, !!user.is_lecturer]);
  const cacheKey = `${user.id}:${limit}`;
  const cached = myNotificationsCache.get(cacheKey);
  if (cached && cached.expiresAt > now && cached.revision === revision && cached.scope === scope) {
    return cached.data;
  }

  // Exact same academic permission predicate as server/services/unread.ts
  const permission = `EXISTS(SELECT 1 FROM records e WHERE (e.courseCode IN ('INT3131','INT3132') OR json_extract(e.j,'$.status')='active') AND (lower(json_extract(e.j,'$.email'))=actor.email OR EXISTS(SELECT 1 FROM json_each(json_extract(e.j,'$.assignments')) a WHERE json_extract(a.value,'$.lecturerId')=e.actorLecturerId)) AND (
    n.type='course_announcement' AND n.academic_campaign_id IS NOT NULL AND e.campaignId=n.academic_campaign_id AND (COALESCE(n.academic_audience_class_ids,'[]')='[]' OR e.class_id IN (SELECT value FROM json_each(n.academic_audience_class_ids)))
    OR (n.type!='course_announcement' OR n.academic_campaign_id IS NULL) AND e.class_id=n.academic_class_id AND (n.academic_enrollment_id IS NULL OR e.id=n.academic_enrollment_id)))`;

  // Separate index-seeking branches avoid full scan on `user_id IS NULL OR email`
  const recipientBranches: { sql: string; args: any[] }[] = [
    { sql: 'n.user_id=?', args: [user.id] },
    ...[...new Set([email, personalEmail].filter(Boolean))].map(addr => ({
      sql: 'n.user_id IS NULL AND n.recipient_email=? COLLATE NOCASE',
      args: [addr],
    })),
  ];

  const personalUnion = recipientBranches
    .map(
      branch => `SELECT * FROM (
        SELECT n.id, 'personal' AS source, n.type, n.subject, n.body, n.status, n.error,
               n.created_at, n.sent_at, n.read_at, n.recipient_email,
               n.academic_class_id, n.academic_enrollment_id, n.academic_campaign_id, n.academic_audience_class_ids
        FROM notifications n CROSS JOIN actor
        WHERE ${branch.sql}
          AND n.type != 'advisor_quota_exceeded'
          AND (actor.role = 'admin' OR n.type != 'faq_question_created')
          AND (n.academic_class_id IS NULL OR (lower(trim(n.recipient_email)) = actor.email AND ${permission}))
        ORDER BY n.created_at DESC
        LIMIT 100
      )`,
    )
    .join(' UNION ALL ');

  const sql = `${selfRecordCteFor(user)},
    personal AS (${personalUnion}),
    system_notices AS (
      SELECT s.id, 'system' AS source, s.type, s.subject, s.body, 'system' AS status, NULL AS error,
             s.created_at, NULL AS sent_at, r.read_at, NULL AS recipient_email,
             NULL AS academic_class_id, NULL AS academic_enrollment_id, NULL AS academic_campaign_id, NULL AS academic_audience_class_ids
      FROM system_notifications s
      LEFT JOIN system_notification_reads r ON r.system_notification_id = s.id AND r.user_id = ?
      CROSS JOIN actor
      WHERE s.active = 1 AND (s.target_role = 'all' OR s.target_role = actor.role)
      ORDER BY s.created_at DESC
      LIMIT 100
    ),
    combined AS (
      SELECT * FROM personal
      UNION ALL
      SELECT * FROM system_notices
    ),
    latest100 AS (
      SELECT * FROM combined ORDER BY created_at DESC LIMIT 100
    )
    SELECT *,
      (SELECT count(*) FROM latest100 WHERE read_at IS NULL) AS _unread_total,
      (SELECT count(*) FROM latest100) AS _visible_total
    FROM latest100
    LIMIT ?`;

  const result = await db.execute({
    sql,
    args: [
      user.role,
      email,
      user.role === 'lecturer' || user.role === 'admin' || user.is_lecturer ? 1 : 0,
      '',
      '',
      ...recipientBranches.flatMap(b => b.args),
      user.id,
      limit,
    ],
  });

  const rawRows = result.rows as any[];
  const unread = rawRows.length ? Number(rawRows[0]._unread_total || 0) : 0;
  const total = rawRows.length ? Number(rawRows[0]._visible_total || 0) : 0;
  const rows = rawRows.map(({ _unread_total, _visible_total, ...rest }) => rest);

  const data: MyNotificationsResult = { rows, unread, total };
  if (myNotificationsCache.size > 1500) myNotificationsCache.clear();
  myNotificationsCache.set(cacheKey, { data, expiresAt: now + CACHE_TTL_MS, scope, revision });
  return data;
}
