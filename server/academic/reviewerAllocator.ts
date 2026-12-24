import type { CourseEnrollment, LecturerInfo } from '../../src/shared/academic';
import type { Snapshot } from './store';
import { course, normalized, reviewerLoad, reviewerPool } from './domain';

export type ReviewerAllocationRow = {
  enrollmentId: string;
  lecturerId: number | null;
  reason: string;
  loadBefore: number;
  loadAfter: number;
};

export type LecturerFairnessSummary = {
  lecturerId: number;
  name: string;
  work_unit: string;
  primaryCount: number;
  coCount: number;
  advisedCount: number;
  targetReviews: number;
  reviewsBefore: number;
  reviewsAfter: number;
  maxReviews: number | null;
};

export type ReviewerPreviewStats = {
  assigned: number;
  unassigned: number;
  sameWorkUnit: number;
  crossWorkUnit: number;
  maxAbsDiff: number;
};

const SCALE = 10_000;
const W_CROSS = 100;

export function advisorCounts(s: Snapshot, semesterId: string) {
  const classIds = new Set(
    s.classes
      .filter(c => c.semesterId === semesterId && c.status === 'active' && course(c).group === 'project')
      .map(c => c.id),
  );
  const counts = new Map<number, { primary: number; co: number; total: number }>();
  for (const e of s.enrollments) {
    if (e.status === 'withdrawn' || !classIds.has(e.classId)) continue;
    const seen = new Set<number>();
    for (const a of e.assignments) {
      if (a.role !== 'primary' && a.role !== 'co') continue;
      let entry = counts.get(a.lecturerId);
      if (!entry) {
        entry = { primary: 0, co: 0, total: 0 };
        counts.set(a.lecturerId, entry);
      }
      if (a.role === 'primary') entry.primary += 1;
      else entry.co += 1;
      if (!seen.has(a.lecturerId)) {
        seen.add(a.lecturerId);
        entry.total += 1;
      }
    }
  }
  return counts;
}

/**
 * Water-filling proportional targets:
 * Distributes `totalReviews` across eligible lecturers proportionally to `advisedCount`
 * (primary + co-advised), clamping any lecturer whose manual quota or already-assigned
 * review count fixes their bound, and proportionally re-allocating the remainder.
 */
export function computeFairTargets(
  pool: LecturerInfo[],
  counts: Map<number, { primary: number; co: number; total: number }>,
  existingLoad: Map<number, number>,
  quotas: Map<number, number>,
  totalReviews: number,
): Map<number, number> {
  const targets = new Map<number, number>();
  const active = new Set(pool.map(l => l.id));
  let remaining = Math.max(0, totalReviews);

  while (active.size > 0) {
    let totalWeight = 0;
    for (const id of active) totalWeight += counts.get(id)?.total ?? 0;

    let clamped = false;
    for (const id of [...active]) {
      const weight = counts.get(id)?.total ?? 0;
      const raw = totalWeight > 0 ? (remaining * weight) / totalWeight : remaining / active.size;
      const minBound = existingLoad.get(id) ?? 0;
      const maxBound = Math.max(minBound, quotas.get(id) ?? Infinity);
      if (raw < minBound - 1e-9) {
        targets.set(id, minBound);
        remaining = Math.max(0, remaining - minBound);
        active.delete(id);
        clamped = true;
      } else if (raw > maxBound + 1e-9) {
        targets.set(id, maxBound);
        remaining = Math.max(0, remaining - maxBound);
        active.delete(id);
        clamped = true;
      }
    }

    if (!clamped) {
      for (const id of active) {
        const weight = counts.get(id)?.total ?? 0;
        const raw = totalWeight > 0 ? (remaining * weight) / totalWeight : remaining / active.size;
        targets.set(id, raw);
      }
      break;
    }
  }

  for (const l of pool) {
    if (!targets.has(l.id)) targets.set(l.id, existingLoad.get(l.id) ?? 0);
  }
  return targets;
}

type Edge = {
  to: number;
  rev: number;
  cap: number;
  cost: number;
  sinkLecturerIndex?: number;
};

class MinHeap {
  private items: { node: number; dist: number }[] = [];
  get size() {
    return this.items.length;
  }
  push(node: number, dist: number) {
    const arr = this.items;
    arr.push({ node, dist });
    let i = arr.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (arr[p].dist <= arr[i].dist) break;
      const tmp = arr[p];
      arr[p] = arr[i];
      arr[i] = tmp;
      i = p;
    }
  }
  pop() {
    const arr = this.items;
    const top = arr[0];
    const last = arr.pop()!;
    if (arr.length > 0) {
      arr[0] = last;
      let i = 0;
      const n = arr.length;
      while (true) {
        let best = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < n && arr[l].dist < arr[best].dist) best = l;
        if (r < n && arr[r].dist < arr[best].dist) best = r;
        if (best === i) break;
        const tmp = arr[i];
        arr[i] = arr[best];
        arr[best] = tmp;
        i = best;
      }
    }
    return top;
  }
}

/**
 * Globally fair reviewer allocator using Min-Cost Max-Flow (Successive Shortest Path
 * with Johnson potentials and dynamic convex lecturer-to-sink edge expansion).
 *
 * Objective (lexicographic):
 *   1. Maximize number of assigned students subject to hard constraints
 *      (no self/co-advisor review, no CN lecturers, respect manual maxReviews quotas).
 *   2. Minimize sum_l (reviewsAfter_l - target_l)^2 so every lecturer's review load
 *      matches their proportional advising load (primary + co-advised).
 *   3. Among maximally fair assignments, maximize same-work-unit pairings.
 */
export function allocateReviewers(
  s: Snapshot,
  semesterId: string,
  classIds?: string[],
): ReviewerAllocationRow[] {
  const pool = [...reviewerPool(s, semesterId)].sort((a, b) => a.id - b.id);
  const activeProjectClassIds = new Set(
    s.classes
      .filter(c => c.semesterId === semesterId && c.status === 'active' && course(c).group === 'project')
      .map(c => c.id),
  );
  const targetClassIds = classIds?.length
    ? new Set(classIds.filter(id => activeProjectClassIds.has(id)))
    : activeProjectClassIds;

  const classCodeById = new Map(s.classes.map(c => [c.id, c.code]));
  const targets = s.enrollments
    .filter(
      e =>
        e.status !== 'withdrawn' &&
        !e.assignments.some(a => a.role === 'reviewer') &&
        targetClassIds.has(e.classId),
    )
    .sort(
      (a, b) =>
        a.studentId.localeCompare(b.studentId) ||
        (classCodeById.get(a.classId) || '').localeCompare(classCodeById.get(b.classId) || '') ||
        a.id.localeCompare(b.id),
    );

  if (!targets.length) return [];

  const counts = advisorCounts(s, semesterId);
  const existingLoad = new Map(pool.map(l => [l.id, reviewerLoad(s, semesterId, l.id)]));
  const quotaMap = new Map<number, number>();
  for (const l of pool) {
    const q = s.quotas.find(item => item.semesterId === semesterId && item.lecturerId === l.id)?.maxReviews;
    if (q != null) quotaMap.set(l.id, q);
  }

  const withPrimary = targets.filter(e => e.assignments.some(a => a.role === 'primary'));
  const totalExisting = [...existingLoad.values()].reduce((sum, n) => sum + n, 0);
  const plannedTotalReviews = totalExisting + withPrimary.length;
  const fairTargets = computeFairTargets(pool, counts, existingLoad, quotaMap, plannedTotalReviews);

  // Build flow network:
  //   0                         = SOURCE
  //   1 .. M                    = assignable target enrollments (with primary advisor)
  //   1 + M .. M + L            = pool lecturers
  //   1 + M + L                 = SINK
  const M = withPrimary.length;
  const L = pool.length;
  const SOURCE = 0;
  const LECTURER_OFFSET = 1 + M;
  const SINK = LECTURER_OFFSET + L;
  const V = SINK + 1;

  const graph: Edge[][] = Array.from({ length: V }, () => []);
  const addEdge = (from: number, to: number, cap: number, cost: number, sinkLecturerIndex?: number) => {
    const fwd: Edge = { to, rev: graph[to].length, cap, cost, sinkLecturerIndex };
    const bwd: Edge = { to: from, rev: graph[from].length, cap: 0, cost: -cost };
    graph[from].push(fwd);
    graph[to].push(bwd);
    return fwd;
  };

  const lecturerById = new Map(s.lecturers.map(l => [l.id, l]));
  const enrollmentEdges: { enrollment: CourseEnrollment; edges: { lecturer: LecturerInfo; edge: Edge }[] }[] = [];

  for (let i = 0; i < M; i++) {
    const e = withPrimary[i];
    const eNode = 1 + i;
    addEdge(SOURCE, eNode, 1, 0);
    const primaryId = e.assignments.find(a => a.role === 'primary')?.lecturerId;
    const primaryUnit = normalized(primaryId ? lecturerById.get(primaryId)?.work_unit : '');
    const assignedIds = new Set(e.assignments.map(a => a.lecturerId));
    const outgoing: { lecturer: LecturerInfo; edge: Edge }[] = [];

    for (let j = 0; j < L; j++) {
      const l = pool[j];
      if (assignedIds.has(l.id)) continue;
      const sameUnit = Boolean(primaryUnit) && normalized(l.work_unit) === primaryUnit;
      const edge = addEdge(eNode, LECTURER_OFFSET + j, 1, sameUnit ? 0 : W_CROSS);
      outgoing.push({ lecturer: l, edge });
    }
    enrollmentEdges.push({ enrollment: e, edges: outgoing });
  }

  // Constant positive offset ensures every forward edge starts >= 0 so Dijkstra + potentials works directly.
  const maxTarget = Math.max(1, ...[...fairTargets.values()]);
  const OFFSET = Math.ceil(2 * SCALE * maxTarget) + SCALE;

  // Dynamic convex lecturer -> sink edge expansion (nextLoadK starts at existingLoad + 1).
  const nextLoadK = pool.map(l => (existingLoad.get(l.id) ?? 0) + 1);
  const maxLoadCap = pool.map(l => {
    const base = existingLoad.get(l.id) ?? 0;
    const q = quotaMap.get(l.id);
    if (q == null) return base + M;
    return Math.min(base + M, Math.max(base, q));
  });

  const pushNextSinkEdge = (j: number) => {
    const k = nextLoadK[j];
    if (k > maxLoadCap[j]) return;
    nextLoadK[j] = k + 1;
    const target = fairTargets.get(pool[j].id) ?? 0;
    const marginalCost = Math.round(SCALE * (2 * k - 1 - 2 * target)) + OFFSET;
    addEdge(LECTURER_OFFSET + j, SINK, 1, marginalCost, j);
  };

  for (let j = 0; j < L; j++) {
    pushNextSinkEdge(j);
  }

  // Successive Shortest Path with Johnson potentials
  const pot = new Float64Array(V);
  const dist = new Float64Array(V);
  const prevNode = new Int32Array(V);
  const prevEdge = new Int32Array(V);

  while (true) {
    dist.fill(Infinity);
    dist[SOURCE] = 0;
    const heap = new MinHeap();
    heap.push(SOURCE, 0);

    while (heap.size > 0) {
      const { node: u, dist: d } = heap.pop();
      if (d > dist[u]) continue;
      const adj = graph[u];
      for (let ei = 0; ei < adj.length; ei++) {
        const edge = adj[ei];
        if (edge.cap <= 0) continue;
        const nd = d + edge.cost + pot[u] - pot[edge.to];
        if (nd < dist[edge.to]) {
          dist[edge.to] = nd;
          prevNode[edge.to] = u;
          prevEdge[edge.to] = ei;
          heap.push(edge.to, nd);
        }
      }
    }

    if (!Number.isFinite(dist[SINK])) break;

    for (let v = 0; v < V; v++) {
      if (Number.isFinite(dist[v])) pot[v] += dist[v];
    }

    // Augment 1 unit along SOURCE -> SINK path
    let usedSinkLecturer: number | undefined;
    for (let v = SINK; v !== SOURCE; v = prevNode[v]) {
      const u = prevNode[v];
      const ei = prevEdge[v];
      const edge = graph[u][ei];
      edge.cap -= 1;
      graph[v][edge.rev].cap += 1;
      if (edge.sinkLecturerIndex !== undefined) usedSinkLecturer = edge.sinkLecturerIndex;
    }

    if (usedSinkLecturer !== undefined) {
      pushNextSinkEdge(usedSinkLecturer);
    }
  }

  // Extract selected lecturer for each enrollment with a primary advisor
  const chosenByEnrollment = new Map<string, LecturerInfo>();
  for (const item of enrollmentEdges) {
    const match = item.edges.find(x => x.edge.cap === 0);
    if (match) chosenByEnrollment.set(item.enrollment.id, match.lecturer);
  }

  // Build ordered preview rows with running loadBefore -> loadAfter
  const runningLoad = new Map(existingLoad);
  return targets.map(e => {
    const primary = s.lecturers.find(l => e.assignments.some(a => a.role === 'primary' && a.lecturerId === l.id));
    if (!primary) {
      return { enrollmentId: e.id, lecturerId: null, reason: 'missing_primary', loadBefore: 0, loadAfter: 0 };
    }
    const selected = chosenByEnrollment.get(e.id);
    if (!selected) {
      const hasNonAdvisorInPool = pool.some(l => !e.assignments.some(a => a.lecturerId === l.id));
      return {
        enrollmentId: e.id,
        lecturerId: null,
        reason: hasNonAdvisorInPool ? 'quota_exhausted' : 'no_eligible_reviewer',
        loadBefore: 0,
        loadAfter: 0,
      };
    }
    const before = runningLoad.get(selected.id) ?? 0;
    runningLoad.set(selected.id, before + 1);
    const sameUnit = Boolean(normalized(primary.work_unit)) && normalized(primary.work_unit) === normalized(selected.work_unit);
    return {
      enrollmentId: e.id,
      lecturerId: selected.id,
      reason: sameUnit ? 'same_work_unit' : normalized(primary.work_unit) ? 'cross_work_unit' : 'missing_work_unit',
      loadBefore: before,
      loadAfter: before + 1,
    };
  });
}

export function buildReviewerSummary(
  s: Snapshot,
  semesterId: string,
  rows: ReviewerAllocationRow[],
): { summary: LecturerFairnessSummary[]; stats: ReviewerPreviewStats } {
  const pool = [...reviewerPool(s, semesterId)].sort((a, b) => a.id - b.id);
  const counts = advisorCounts(s, semesterId);
  const beforeLoad = new Map(pool.map(l => [l.id, reviewerLoad(s, semesterId, l.id)]));
  const afterLoad = new Map(beforeLoad);
  const quotaMap = new Map<number, number>();
  for (const l of pool) {
    const q = s.quotas.find(item => item.semesterId === semesterId && item.lecturerId === l.id)?.maxReviews;
    if (q != null) quotaMap.set(l.id, q);
  }

  let assigned = 0;
  let unassigned = 0;
  let sameWorkUnit = 0;
  let crossWorkUnit = 0;
  for (const row of rows) {
    if (row.lecturerId != null) {
      assigned += 1;
      afterLoad.set(row.lecturerId, (afterLoad.get(row.lecturerId) ?? 0) + 1);
      if (row.reason === 'same_work_unit') sameWorkUnit += 1;
      else if (row.reason === 'cross_work_unit') crossWorkUnit += 1;
    } else {
      unassigned += 1;
    }
  }

  const totalAfter = [...afterLoad.values()].reduce((sum, n) => sum + n, 0);
  const fairTargets = computeFairTargets(pool, counts, beforeLoad, quotaMap, totalAfter);

  const summary: LecturerFairnessSummary[] = pool
    .map(l => {
      const c = counts.get(l.id) ?? { primary: 0, co: 0, total: 0 };
      const target = Math.round((fairTargets.get(l.id) ?? 0) * 10) / 10;
      return {
        lecturerId: l.id,
        name: l.name,
        work_unit: l.work_unit || '',
        primaryCount: c.primary,
        coCount: c.co,
        advisedCount: c.total,
        targetReviews: target,
        reviewsBefore: beforeLoad.get(l.id) ?? 0,
        reviewsAfter: afterLoad.get(l.id) ?? 0,
        maxReviews: quotaMap.get(l.id) ?? null,
      };
    })
    .sort((a, b) => b.advisedCount - a.advisedCount || a.name.localeCompare(b.name, 'vi'));

  const maxAbsDiff = summary.reduce((max, row) => {
    const diff = Math.abs(row.reviewsAfter - row.targetReviews);
    return diff > max ? diff : max;
  }, 0);

  return {
    summary,
    stats: {
      assigned,
      unassigned,
      sameWorkUnit,
      crossWorkUnit,
      maxAbsDiff: Math.round(maxAbsDiff * 10) / 10,
    },
  };
}
