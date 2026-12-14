import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseDriveUrl } from '../../src/shared/drive';
import { isValidMimeForRole, setDriveVerifierForTests } from '../../server/services/googleDrive';
import { createAcademicFixture } from './fixture';
import { db } from '../../server/db';
import { createSemester, createClass } from '../../server/academic/service';
import { updateCampaign } from '../../server/academic/campaigns';
import { commit, snapshot } from '../../server/academic/store';
import { newEnrollment } from '../../server/academic/domain';
import { changeTopic, approveTopic } from '../../server/academic/topics';
import { checkSubmissionDriveLinks, submitBundle } from '../../server/academic/submissions';
import type { AuthenticatedUser } from '../../server/types';

const admin: AuthenticatedUser = { id: 1, role: 'admin', name: 'Khoa', email: 'admin@vnu.edu.vn' };
const alpha: AuthenticatedUser = { id: 2, role: 'lecturer', name: 'TS. Alpha', email: 'alpha@vnu.edu.vn' };

const validPdf = {
  bytes: Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF'),
  name: 'bao-cao.pdf',
  mime: 'application/pdf',
};

test('parseDriveUrl extracts fileId, resourcekey and /preview URLs while rejecting folders and non-file links', () => {
  const slides = parseDriveUrl('https://docs.google.com/presentation/d/abc_123-XY/edit?usp=sharing');
  assert.equal(slides?.fileId, 'abc_123-XY');
  assert.equal(slides?.kind, 'google_slides');
  assert.equal(slides?.previewUrl, 'https://docs.google.com/presentation/d/abc_123-XY/preview');

  const slidesMultiUser = parseDriveUrl('https://docs.google.com/presentation/u/1/d/slide99/present?resourcekey=0-rk123');
  assert.equal(slidesMultiUser?.fileId, 'slide99');
  assert.equal(slidesMultiUser?.resourceKey, '0-rk123');
  assert.equal(slidesMultiUser?.previewUrl, 'https://docs.google.com/presentation/d/slide99/preview?resourcekey=0-rk123');

  const driveFile = parseDriveUrl('https://drive.google.com/file/d/vid_456/view?usp=drive_link&resourcekey=0-abc');
  assert.equal(driveFile?.fileId, 'vid_456');
  assert.equal(driveFile?.kind, 'drive_file');
  assert.equal(driveFile?.previewUrl, 'https://drive.google.com/file/d/vid_456/preview?resourcekey=0-abc');

  const openLink = parseDriveUrl('https://drive.google.com/open?id=openId77');
  assert.equal(openLink?.fileId, 'openId77');
  assert.equal(openLink?.previewUrl, 'https://drive.google.com/file/d/openId77/preview');

  const ucLink = parseDriveUrl('https://drive.google.com/uc?export=download&id=ucId88');
  assert.equal(ucLink?.fileId, 'ucId88');

  // Rejected links: folders, Drive home, Google Docs/Sheets, HTTP, credentials, spoofed hosts
  for (const bad of [
    '',
    'http://drive.google.com/file/d/abc/view',
    'https://user:pass@drive.google.com/file/d/abc/view',
    'https://drive.google.com.evil.example/file/d/abc/view',
    'https://drive.google.com/drive/my-drive',
    'https://drive.google.com/drive/folders/14Fm4yP-2Psj_qMpzI0pBARkcww1sblA3',
    'https://drive.google.com/drive/u/0/folders/14Fm4yP-2Psj_qMpzI0pBARkcww1sblA3',
    'https://docs.google.com/document/d/doc123/edit',
    'https://docs.google.com/spreadsheets/d/sheet123/edit',
    'https://youtu.be/dQw4w9WgXcQ',
  ]) {
    assert.equal(parseDriveUrl(bad), null, `Expected null for ${bad}`);
  }
});

test('isValidMimeForRole enforces presentation formats for slides and video formats for demo', () => {
  assert.equal(isValidMimeForRole('slides', 'application/vnd.google-apps.presentation'), true);
  assert.equal(isValidMimeForRole('slides', 'application/pdf', 'slides.pdf'), true);
  assert.equal(isValidMimeForRole('slides', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'deck.pptx'), true);
  assert.equal(isValidMimeForRole('slides', 'application/octet-stream', 'deck.pptx'), true);
  assert.equal(isValidMimeForRole('slides', 'video/mp4', 'demo.mp4'), false);
  assert.equal(isValidMimeForRole('slides', 'application/vnd.google-apps.folder', 'Folder'), false);

  assert.equal(isValidMimeForRole('demo', 'video/mp4', 'demo.mp4'), true);
  assert.equal(isValidMimeForRole('demo', 'video/quicktime', 'demo.mov'), true);
  assert.equal(isValidMimeForRole('demo', 'application/octet-stream', 'demo.mkv'), true);
  assert.equal(isValidMimeForRole('demo', 'application/pdf', 'report.pdf'), false);
  assert.equal(isValidMimeForRole('demo', 'application/vnd.google-apps.presentation', 'slides'), false);
  assert.equal(isValidMimeForRole('demo', 'application/vnd.google-apps.folder', 'Folder'), false);
});

test('submitBundle hard-blocks inaccessible, trashed, or mistyped Drive files and stores verified metadata on success', async () => {
  const previousCwd = process.cwd();
  const tempDir = await mkdtemp(join(tmpdir(), 'drive-test-'));
  process.chdir(tempDir);
  const client = await createAcademicFixture();
  try {
    await createSemester(admin, 2026, '1');
    const c = await createClass(admin, { semesterId: '2026-2027-1', courseCode: 'INT3132', section: '1' });
    const parent = (await snapshot()).campaigns!.find(p => p.id === c.campaignId)!;
    await updateCampaign(admin, parent.id, { expectedRevision: parent.revision, status: 'active' });
    const s = await snapshot();
    const active = s.classes.find(x => x.id === c.id)!;
    const enrollment = newEnrollment(active, { studentId: '24020001', name: 'SV Test Drive', className: 'QH-2024' });
    changeTopic(enrollment, 'Hệ thống kiểm thử chia sẻ Drive');
    enrollment.assignments = [{ id: 'asg-1', lecturerId: 1, role: 'primary', assignedAt: new Date().toISOString() }];
    approveTopic(s, active, enrollment, alpha);
    await commit(s, admin.id, 'test.seed', {
      enrollments: [enrollment],
      users: [{ studentId: '24020001', email: '24020001@vnu.edu.vn', name: 'SV Test Drive', dob: '', className: 'QH-2024' }],
    });
    const svRow = (await db.execute({ sql: 'SELECT id, email, name, role FROM users WHERE email=?', args: ['24020001@vnu.edu.vn'] })).rows[0] as any;
    const sv: AuthenticatedUser = { id: Number(svRow.id), role: 'student', name: String(svRow.name), email: String(svRow.email) };

    const fresh = async () => (await snapshot()).enrollments.find(x => x.id === enrollment.id)!;

    // 1. Folder URL rejected immediately before verifier runs
    await assert.rejects(
      submitBundle(sv, enrollment.id, {
        expectedRevision: (await fresh()).revision,
        slidesUrl: 'https://drive.google.com/drive/folders/folder123',
        demoUrl: 'https://drive.google.com/file/d/demo123/view',
      }, validPdf),
      (err: any) => err.code === 'INVALID_DRIVE_URL' && err.status === 422,
    );

    // 2. Private file hard-blocked (422 DRIVE_ACCESS_DENIED) and no version saved
    setDriveVerifierForTests(async (role, _url, parsed) => (
      role === 'demo'
        ? { ok: false, role, code: 'DRIVE_ACCESS_DENIED', fileId: parsed.fileId, message: 'Video chưa mở quyền xem công khai.' }
        : { ok: true, role, fileId: parsed.fileId, name: 'Slides.pptx', mimeType: 'application/vnd.google-apps.presentation', previewUrl: parsed.previewUrl, message: 'OK' }
    ));

    const checkPrivate = await checkSubmissionDriveLinks(sv, enrollment.id, {
      slidesUrl: 'https://docs.google.com/presentation/d/slide123/edit',
      demoUrl: 'https://drive.google.com/file/d/private123/view',
    });
    assert.equal(checkPrivate.ok, false);
    assert.equal(checkPrivate.slides.ok, true);
    assert.equal(checkPrivate.demo.ok, false);
    assert.equal(checkPrivate.demo.code, 'DRIVE_ACCESS_DENIED');

    await assert.rejects(
      submitBundle(sv, enrollment.id, {
        expectedRevision: (await fresh()).revision,
        slidesUrl: 'https://docs.google.com/presentation/d/slide123/edit',
        demoUrl: 'https://drive.google.com/file/d/private123/view',
      }, validPdf),
      (err: any) => err.code === 'DRIVE_ACCESS_DENIED' && err.status === 422,
    );
    assert.equal((await fresh()).versions.length, 1);

    // 3. Trashed file hard-blocked (422 DRIVE_FILE_TRASHED)
    setDriveVerifierForTests(async (role, _url, parsed) => (
      role === 'slides'
        ? { ok: false, role, code: 'DRIVE_FILE_TRASHED', fileId: parsed.fileId, message: 'Tệp nằm trong thùng rác.' }
        : { ok: true, role, fileId: parsed.fileId, name: 'Demo.mp4', mimeType: 'video/mp4', previewUrl: parsed.previewUrl, message: 'OK' }
    ));
    await assert.rejects(
      submitBundle(sv, enrollment.id, {
        expectedRevision: (await fresh()).revision,
        slidesUrl: 'https://docs.google.com/presentation/d/trashed123/edit',
        demoUrl: 'https://drive.google.com/file/d/demo123/view',
      }, validPdf),
      (err: any) => err.code === 'DRIVE_FILE_TRASHED' && err.status === 422,
    );

    // 4. Wrong MIME type hard-blocked (422 DRIVE_INVALID_TYPE)
    setDriveVerifierForTests(async (role, _url, parsed) => (
      role === 'demo'
        ? { ok: false, role, code: 'DRIVE_INVALID_TYPE', fileId: parsed.fileId, message: 'Không phải tệp video.' }
        : { ok: true, role, fileId: parsed.fileId, name: 'Slides.pptx', mimeType: 'application/vnd.google-apps.presentation', previewUrl: parsed.previewUrl, message: 'OK' }
    ));
    await assert.rejects(
      submitBundle(sv, enrollment.id, {
        expectedRevision: (await fresh()).revision,
        slidesUrl: 'https://docs.google.com/presentation/d/slide123/edit',
        demoUrl: 'https://drive.google.com/file/d/zip123/view',
      }, validPdf),
      (err: any) => err.code === 'DRIVE_INVALID_TYPE' && err.status === 422,
    );

    // 5. Upstream Drive outage returns 503 DRIVE_CHECK_UNAVAILABLE
    setDriveVerifierForTests(async (role, _url, parsed) => ({
      ok: false,
      role,
      code: 'DRIVE_CHECK_UNAVAILABLE',
      fileId: parsed.fileId,
      message: 'Google Drive tạm thời không phản hồi.',
    }));
    await assert.rejects(
      submitBundle(sv, enrollment.id, {
        expectedRevision: (await fresh()).revision,
        slidesUrl: 'https://docs.google.com/presentation/d/slide123/edit',
        demoUrl: 'https://drive.google.com/file/d/demo123/view',
      }, validPdf),
      (err: any) => err.code === 'DRIVE_CHECK_UNAVAILABLE' && err.status === 503,
    );

    // 6. Valid public files succeed and persist verified file names & timestamp
    setDriveVerifierForTests(async (role, _url, parsed) => ({
      ok: true,
      role,
      fileId: parsed.fileId,
      name: role === 'slides' ? 'Slide_Cuoi_Ky.pptx' : 'Video_Demo_App.mp4',
      mimeType: role === 'slides' ? 'application/vnd.google-apps.presentation' : 'video/mp4',
      previewUrl: parsed.previewUrl,
      message: 'Đã xác minh quyền xem công khai.',
      checkedBy: 'drive_api',
    }));

    const submitted = await submitBundle(sv, enrollment.id, {
      expectedRevision: (await fresh()).revision,
      slidesUrl: 'https://docs.google.com/presentation/d/slide123/edit',
      demoUrl: 'https://drive.google.com/file/d/demo123/view',
    }, validPdf);
    const latest = submitted.versions.at(-1)!;
    assert.equal(latest.state, 'submitted');
    assert.equal(latest.slidesName, 'Slide_Cuoi_Ky.pptx');
    assert.equal(latest.demoName, 'Video_Demo_App.mp4');
    assert.ok(latest.driveCheckedAt);
  } finally {
    setDriveVerifierForTests(null);
    client.close();
    process.chdir(previousCwd);
    await rm(tempDir, { recursive: true, force: true });
  }
});
