import { feature, applyFilters } from './navigation';
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { mkdir, readFile } from 'node:fs/promises';
import * as XLSX from 'xlsx';

const previewOrigin = `http://127.0.0.1:${process.env.ACADEMIC_PREVIEW_PORT || 4318}`;
const screenshots = 'scratch/academic-ui-results/previews';

test('Khoa checks mail connectivity without sending messages and sees the server IP restriction', async ({ browser }) => {
  const { page, context, errors } = await session(browser, 'admin');
  const providerRequests: string[] = []; const historyRequests:string[]=[];
  try {
    await context.route('**/api/admin/notifications?*', route => { historyRequests.push(route.request().url()); return route.fulfill({ json: { items: [], total: 0, page: 1, limit: 25, totalPages: 1 } }); });
    await context.route('**/api/admin/notifications/stats', route => route.fulfill({ json: { provider: 'brevo', daily_cap: 250, sent_today: 0, remaining_today: 250, statuses: {} } }));
    let checks = 0;
    await context.route('**/api/admin/email/diagnostics', route => {
      providerRequests.push(route.request().method()); checks++;
      return route.fulfill({ json: checks === 1
        ? { provider: 'brevo', status: 'ip_blocked', checkedAt: '2026-10-29T04:00:00Z', message: 'Brevo chưa cho phép IP đi ra của máy chủ này.', blockedIp: '192.0.2.44', sender: 'sender@example.org' }
        : { provider: 'brevo', status: 'connected', checkedAt: '2026-10-29T04:01:00Z', message: 'Máy chủ đã kết nối Brevo thành công. Chưa gửi thư.' } });
    });
    page.on('request', request => { if (request.method() !== 'GET' && request.url().includes('/api/admin/')) providerRequests.push('unexpected-write'); });
    await page.goto('/#/system/notifications');
    await page.getByRole('button', { name: 'Kiểm tra kết nối email', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Brevo chưa cho phép IP');
    await expect(page.getByRole('status')).toContainText('192.0.2.44');
    await page.getByRole('button', { name: 'Kiểm tra kết nối email', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('đã kết nối Brevo thành công');
    await expect(page.getByText('IP máy chủ cần được cho phép:')).toHaveCount(0);
    expect(providerRequests).toEqual(['GET', 'GET']); expect(historyRequests).toHaveLength(1); expect(errors).toEqual([]);
  } finally { await context.close(); }
});
async function session(browser: Browser, role: 'admin' | 'student' | 'lecturer' | 'reviewer' | 'legacy-student', mobile = false) {
  const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 } });
  await context.route('**/*', route => { const url = new URL(route.request().url()); return ['127.0.0.1', 'localhost'].includes(url.hostname) || url.protocol === 'blob:' || url.protocol === 'data:' ? route.continue() : route.abort(); });
  const response = await context.request.get(`${previewOrigin}/__academic_preview/session?role=${role}`); const data = await response.json();
  await context.addInitScript(data => { if(location.protocol!=='http:'&&location.protocol!=='https:')return; localStorage.setItem('token', data.token); localStorage.setItem('user', JSON.stringify(data.user)); }, data);
  const page = await context.newPage(); const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  const classes = (await (await context.request.get(`${previewOrigin}/api/me/classes`, { headers: { Authorization: `Bearer ${data.token}` } })).json()).classes;
  return { context, page, token: data.token, classes, errors };
}
async function openReport(page:Page){await feature(page,'students');await page.getByRole('row').filter({hasText:'24020001'}).getByRole('button',{name:/^(Chấm điểm|Đã chấm|Xem bài nộp)/}).click();}

function pdf() {
  const stream = 'BT /F1 18 Tf 30 350 Td (Academic project report) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let output = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((o, i) => { offsets.push(Buffer.byteLength(output)); output += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(output); output += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(x => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(output);
}

test('project overview opens a single student list with stage filters and no profile action',async({browser})=>{
 const {page,context,classes,errors}=await session(browser,'admin'),c=classes.find(c=>c.courseCode==='INT3132');
 try{
  await page.goto(`/#/campaigns/${c.campaignId}`);await expect(page.getByRole('heading',{name:'Tổng quan Quản trị'})).toBeVisible();
  await page.getByRole('region',{name:'Chức năng quản lý'}).getByRole('button',{name:'Danh sách sinh viên',exact:true}).click();
  await applyFilters(page,{'Lớp học phần':c.id,'Phân công':'missingReviewer'});await page.getByLabel('Tìm sinh viên',{exact:true}).fill('24020001');
  await expect(page.getByText('Sinh viên An',{exact:true})).toHaveCount(1);
  for(const name of ['Tư cách','Thao tác'])await expect(page.getByRole('columnheader',{name,exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:/^(Mở|Xem) hồ sơ$/})).toHaveCount(0);await expect(page.getByRole('columnheader',{name:'Điểm GVHD',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Import danh sách',exact:true}).click();await expect(page.locator('input[type=file]').first()).toBeVisible();
  await feature(page,'overview');await expect(page.getByRole('heading',{name:'Tổng quan Quản trị'})).toBeVisible();expect(page.url()).toContain('classId='+c.id);expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('Khoa searches lecturers locally and saves one assignment row while keeping other drafts',async({browser})=>{
  const {page,context,classes,token,errors}=await session(browser,'admin'),c=classes.find(c=>c.courseCode==='INT3132'),headers={Authorization:'Bearer '+token};
  const records=await(await context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}/enrollments?classId=${c.id}`,{headers})).json();
  const before=records.items.find(e=>e.studentId==='24020002'),other=records.items.find(e=>e.studentId==='24020003');const calls:{method:string;url:string}[]=[];
  page.on('request',r=>{if(r.url().includes('/api/'))calls.push({method:r.method(),url:r.url()});});
  try{
    await page.goto(`/#/campaigns/${c.campaignId}?tab=students&classId=${c.id}`);const row=page.getByRole('row').filter({hasText:'24020002'}),otherRow=page.getByRole('row').filter({hasText:'24020003'});
    await row.getByRole('button',{name:'Sửa phân công 24020002',exact:true}).click();await expect(row.getByRole('button',{name:'Lưu phân công 24020002',exact:true})).toBeDisabled();
    const initial=calls.length;await row.getByRole('button',{name:'GVHD chính 24020002',exact:true}).click();let dialog=page.getByRole('dialog',{name:'Chọn GVHD chính · 24020002',exact:true});const input=dialog.getByRole('combobox',{name:'Tìm GVHD chính',exact:true});
    await input.fill('delta');await expect(dialog.getByRole('option',{name:/CN\. Delta/})).toBeDisabled();await expect(dialog).toContainText('Chỉ đồng hướng dẫn');
    await input.fill('alpha@vnu.edu.vn');await expect(dialog.getByRole('option')).toHaveCount(1);expect(calls).toHaveLength(initial);await input.press('ArrowDown');await input.press('Enter');await expect(dialog).toHaveCount(0);
    await row.getByRole('button',{name:'Đồng hướng dẫn 24020002',exact:true}).click();dialog=page.getByRole('dialog',{name:'Chọn Đồng hướng dẫn · 24020002',exact:true});
    await dialog.getByRole('combobox',{name:'Tìm Đồng hướng dẫn',exact:true}).fill('delta@');await dialog.getByRole('option',{name:/CN\. Delta/}).click();await expect(dialog.getByRole('button',{name:'Bỏ CN. Delta',exact:true})).toBeVisible();
    await dialog.getByRole('combobox',{name:'Tìm Đồng hướng dẫn',exact:true}).fill('khoa');await expect(dialog.getByRole('option',{name:/TS\. Khoa/})).toHaveAttribute('aria-selected','true');
    await dialog.getByRole('button',{name:'Bỏ CN. Delta',exact:true}).click();await expect(dialog.getByRole('button',{name:'Bỏ CN. Delta',exact:true})).toHaveCount(0);
    await dialog.getByRole('combobox',{name:'Tìm Đồng hướng dẫn',exact:true}).fill('delta');await dialog.getByRole('option',{name:/CN\. Delta/}).click();await dialog.getByRole('button',{name:'Xong',exact:true}).click();
    await row.getByRole('button',{name:'GVNX 24020002',exact:true}).click();dialog=page.getByRole('dialog',{name:'Chọn GVNX · 24020002',exact:true});await dialog.getByRole('combobox',{name:'Tìm GVNX',exact:true}).fill('gamma');await dialog.getByRole('option',{name:/ThS\. Gamma/}).click();
    await otherRow.getByRole('button',{name:'Sửa phân công 24020003',exact:true}).click();await otherRow.getByRole('button',{name:'Đồng hướng dẫn 24020003',exact:true}).click();dialog=page.getByRole('dialog',{name:'Chọn Đồng hướng dẫn · 24020003',exact:true});await dialog.getByRole('combobox',{name:'Tìm Đồng hướng dẫn',exact:true}).fill('beta@');await dialog.getByRole('option',{name:/TS\. Beta/}).click();await dialog.getByRole('button',{name:'Xong',exact:true}).click();
    await expect(page.getByRole('button',{name:'Lưu thay đổi (2)',exact:true})).toBeVisible();expect(calls.some(r=>r.method==='PATCH')).toBe(false);
    const request=page.waitForRequest(r=>r.method()==='PATCH'&&r.url().includes('/enrollments/bulk'));await row.getByRole('button',{name:'Lưu phân công 24020002',exact:true}).click();const submitted=(await request).postDataJSON().rows;expect(submitted).toHaveLength(1);expect(submitted[0].enrollmentId).toBe(before.id);
    await expect(page.getByRole('button',{name:'Lưu thay đổi (1)',exact:true})).toBeVisible();await expect(row.getByRole('button',{name:'Lưu phân công 24020002',exact:true})).toBeDisabled();await expect(otherRow.getByRole('button',{name:'Lưu phân công 24020003',exact:true})).toBeEnabled();
    const after=await(await context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}/enrollments?classId=${c.id}`,{headers})).json();const saved=after.items.find(e=>e.id===before.id);
    expect(saved.assignments.map(a=>[a.role,a.lecturerId]).sort()).toEqual([['primary',1],['co',99],['co',4],['reviewer',3]].sort());expect(after.items.find(e=>e.id===other.id).assignments).toEqual(other.assignments);
    await row.getByRole('button',{name:'Đóng phân công 24020002',exact:true}).click();await expect(row).toContainText('CN. Delta');await page.getByRole('button',{name:'Hủy thay đổi',exact:true}).click();
    await page.reload();await expect(row).toContainText('CN. Delta');expect(errors).toEqual([]);
  }finally{
    // Keep the shared fixture's assignments intact for the following role cases.
    const current=await(await context.request.get(`${previewOrigin}/api/enrollments/${before.id}`,{headers})).json();
    const restored=await context.request.put(`${previewOrigin}/api/admin/enrollments/${before.id}/assignments`,{headers,data:{expectedRevision:current.revision,assignments:before.assignments.map(({role,lecturerId})=>({role,lecturerId}))}});expect(restored.status()).toBe(200);
    await context.close();
  }
});

test('lecturer picker supports Vietnamese input, keyboard, removal and a mobile sheet without saving automatically',async({browser})=>{
  const {page,context,classes,errors}=await session(browser,'admin',true),c=classes.find(c=>c.courseCode==='INT3132');const writes:string[]=[];page.on('request',r=>{if(r.method()!=='GET'&&r.url().includes('/api/'))writes.push(r.url());});
  try{
    await page.goto(`/#/campaigns/${c.campaignId}?tab=students&classId=${c.id}`);const row=page.getByRole('row').filter({hasText:'24020003'});await row.getByRole('button',{name:'Sửa phân công 24020003',exact:true}).click();await row.getByRole('button',{name:'GVHD chính 24020003',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Chọn GVHD chính · 24020003',exact:true}),input=dialog.getByRole('combobox',{name:'Tìm GVHD chính',exact:true});await expect(dialog).toHaveAttribute('aria-modal','true');const bounds=(await dialog.boundingBox())!;expect(bounds.x).toBeGreaterThanOrEqual(0);expect(bounds.x+bounds.width).toBeLessThanOrEqual(390);
    await input.dispatchEvent('compositionstart');await input.fill('Bêt');await input.press('Enter');await expect(dialog).toBeVisible();await expect(row.getByRole('button',{name:'Lưu phân công 24020003',exact:true})).toBeDisabled();
    await input.fill('Béta');await input.dispatchEvent('compositionend',{data:'Béta'});await expect(dialog.getByRole('option',{name:/TS\. Beta/})).toHaveCount(1);await input.press('ArrowDown');await input.press('Enter');await expect(dialog).toHaveCount(0);await expect(row.getByRole('button',{name:'GVHD chính 24020003',exact:true})).toBeFocused();
    await row.getByRole('button',{name:'GVHD chính 24020003',exact:true}).click();await dialog.getByRole('button',{name:'Bỏ lựa chọn',exact:true}).click();await expect(row.getByRole('button',{name:'GVHD chính 24020003',exact:true})).toHaveText('Chưa phân công');
    await row.getByRole('button',{name:'GVHD chính 24020003',exact:true}).click();await input.fill('không có giảng viên này');await expect(dialog.getByRole('status')).toHaveText('Không tìm thấy giảng viên.');await input.press('Escape');await expect(dialog).toHaveCount(0);
    await page.getByRole('button',{name:'Hủy thay đổi',exact:true}).click();await row.getByRole('button',{name:'Sửa phân công 24020003',exact:true}).click();await expect(row.getByRole('button',{name:'GVHD chính 24020003',exact:true})).toContainText('ThS. Gamma');expect(writes).toEqual([]);expect(errors).toEqual([]);
  }finally{await context.close();}
});

test('review edits save beside the form, retain errors, block edits while saving and cancel one row only',async({browser})=>{
  const {page,context,classes,token,errors}=await session(browser,'admin'),c=classes.find(c=>c.courseCode==='INT3132'),headers={Authorization:'Bearer '+token};
  const before=await(await context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}/enrollments?classId=${c.id}`,{headers})).json(),target=before.items.find(e=>e.studentId==='24020002');
  let release:()=>void=()=>{},started:()=>void=()=>{},failed=false;const gate=new Promise<void>(resolve=>release=resolve),began=new Promise<void>(resolve=>started=resolve);
  await context.route(/\/enrollments\/bulk$/,async route=>{if(!failed){failed=true;return route.fulfill({status:409,json:{error:{code:'REVISION_CONFLICT',message:'Kiểm tra lại nội dung trước khi lưu.'}}});}started();await gate;return route.continue();});
  try{
    await page.goto(`/#/campaigns/${c.campaignId}?tab=students&classId=${c.id}`);const row=page.getByRole('row').filter({hasText:'24020002'}),other=page.getByRole('row').filter({hasText:'24020003'});
    for(const r of [row,other])await r.locator('summary').filter({hasText:'Yêu cầu sửa bài'}).click();
    const form=row.getByRole('group',{name:'Thao tác yêu cầu sửa 24020002',exact:true}),text=row.getByRole('textbox',{name:'Yêu cầu sửa 24020002',exact:true});
    await row.getByRole('checkbox',{name:'Cần sửa',exact:true}).check();await text.fill('Bổ sung kết quả thực nghiệm và nguồn dữ liệu.');await other.getByRole('textbox',{name:'Yêu cầu sửa 24020003',exact:true}).fill('Giữ thay đổi của sinh viên khác.');
    await form.getByRole('button',{name:'Lưu yêu cầu sửa 24020002',exact:true}).click();await expect(form.getByRole('alert')).toContainText('Kiểm tra lại nội dung');await expect(text).toHaveValue('Bổ sung kết quả thực nghiệm và nguồn dữ liệu.');
    await form.getByRole('button',{name:'Lưu yêu cầu sửa 24020002',exact:true}).click();await began;await expect(text).toBeDisabled();await expect(row.getByRole('checkbox',{name:'Cần sửa',exact:true})).toBeDisabled();await expect(form.getByRole('button',{name:'Lưu yêu cầu sửa 24020002',exact:true})).toHaveText('Đang lưu…');
    release();await expect(form.getByRole('status')).toHaveText('Đã lưu thay đổi.');await expect(page.getByRole('button',{name:'Lưu thay đổi (1)',exact:true})).toBeVisible();
    await text.fill('Bản thay đổi sẽ được hủy.');await form.getByRole('button',{name:'Hủy thay đổi dòng 24020002',exact:true}).click();await expect(text).toHaveValue('Bổ sung kết quả thực nghiệm và nguồn dữ liệu.');await expect(other.getByRole('textbox',{name:'Yêu cầu sửa 24020003',exact:true})).toHaveValue('Giữ thay đổi của sinh viên khác.');
    await page.setViewportSize({width:390,height:844});await expect(form.getByRole('button',{name:'Lưu yêu cầu sửa 24020002',exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.getByRole('button',{name:'Hủy thay đổi',exact:true}).click();expect(errors).toEqual([]);
  }finally{release();const fresh=await(await context.request.get(`${previewOrigin}/api/enrollments/${target.id}`,{headers})).json();expect((await context.request.put(`${previewOrigin}/api/enrollments/${target.id}/submission/review`,{headers,data:{expectedRevision:fresh.revision,needsRevision:target.needsRevision,comment:target.reviewComment}})).status()).toBe(200);await context.close();}
});

test('content editors expose footer save and cancel, retain failed text and guard navigation',async({browser})=>{
  const {page,context,classes,errors}=await session(browser,'admin'),c=classes.find(c=>c.courseCode==='INT3132');let fail=true;
  await context.route(/\/api\/admin\/campaigns\/[^/]+\/settings$/,route=>fail?route.fulfill({status:409,json:{error:{code:'REVISION_CONFLICT',message:'Thiết lập đã thay đổi; nội dung đang soạn được giữ.'}}}):route.continue());
  try{
    await page.goto(`/#/campaigns/${c.campaignId}?tab=plan-editor`);const footer=page.getByRole('region',{name:'Lưu nội dung',exact:true}),text=page.locator('textarea');
    await text.fill('Kế hoạch nhập để kiểm tra UX lưu cuối trang.');await footer.getByRole('button',{name:'Lưu nội dung',exact:true}).click();await expect(footer.getByRole('alert')).toContainText('đang soạn được giữ');await expect(text).toHaveValue('Kế hoạch nhập để kiểm tra UX lưu cuối trang.');
    await page.getByRole('navigation',{name:'Chức năng nhóm môn'}).locator('[data-campaign-tab="students"]').click();let guard=page.getByRole('dialog',{name:'Thay đổi chưa lưu',exact:true});await expect(guard).toBeVisible();await guard.getByRole('button',{name:'Ở lại',exact:true}).click();await expect(text).toHaveValue('Kế hoạch nhập để kiểm tra UX lưu cuối trang.');
    fail=false;await footer.getByRole('button',{name:'Lưu nội dung',exact:true}).click();await expect(footer.getByRole('status')).toHaveText('Đã lưu nội dung.');await expect(footer.getByRole('button',{name:'Lưu nội dung',exact:true})).toBeDisabled();
    for(const tab of ['guide-editor','faq-editor']){await feature(page,tab);await expect(text).toHaveAttribute('placeholder',tab==='guide-editor'?'Nhập nội dung hướng dẫn sử dụng bằng Markdown...':'Nhập nội dung FAQ theo định dạng Markdown...');const original=await text.inputValue();await text.fill('Nội dung chưa lưu '+tab);await footer.getByRole('button',{name:'Hủy thay đổi',exact:true}).click();await expect(text).toHaveValue(original);}
    await page.setViewportSize({width:390,height:844});await text.fill('FAQ sửa rồi lưu khi chuyển màn.');await page.getByRole('button',{name:'Chọn học kỳ và nhóm môn'}).focus();await page.getByRole('navigation',{name:'Chức năng nhóm môn'}).locator('[data-campaign-tab="students"]').click();guard=page.getByRole('dialog',{name:'Thay đổi chưa lưu',exact:true});await guard.getByRole('button',{name:'Lưu và tiếp tục',exact:true}).click();await expect(page).toHaveURL(/tab=students/);expect(errors).toEqual([]);
  }finally{await context.close();}
});

test('internship rules have footer controls and protect unsaved text without writing when cancelled',async({browser})=>{
  const {page,context,classes,errors}=await session(browser,'admin'),c=classes.find(c=>c.legacy);const writes:string[]=[];
  page.on('request',r=>{if(r.method()!=='GET'&&r.url().includes('/api/'))writes.push(r.url());});
  try{
    await page.goto(`/#/campaigns/${c.campaignId}?tab=rules-editor`);const text=page.getByPlaceholder('Nhập nội dung quy định theo định dạng Markdown...'),footer=page.getByRole('region',{name:'Lưu nội dung',exact:true});await expect(text).toBeVisible();const original=await text.inputValue();
    await text.fill('Quy định sửa để kiểm tra hủy.');await footer.getByRole('button',{name:'Hủy thay đổi',exact:true}).click();await expect(text).toHaveValue(original);
    await text.fill('Quy định chưa lưu khi chuyển trang.');await page.getByRole('navigation',{name:'Chức năng nhóm môn'}).locator('[data-campaign-tab="students"]').click();const guard=page.getByRole('dialog',{name:'Thay đổi chưa lưu',exact:true});await expect(guard).toBeVisible();await guard.getByRole('button',{name:'Ở lại',exact:true}).click();await expect(text).toHaveValue('Quy định chưa lưu khi chuyển trang.');
    await footer.getByRole('button',{name:'Hủy thay đổi',exact:true}).click();expect(writes).toEqual([]);expect(errors).toEqual([]);
  }finally{await context.close();}
});

test('student topic form stays open with typed text after a failed save',async({browser})=>{
  const {page,context,classes,errors}=await session(browser,'student'),c=classes.find(c=>c.courseCode==='INT3132');
  await context.route(/\/api\/enrollments\/[^/]+\/topic$/,route=>route.request().method()==='PUT'?route.fulfill({status:409,json:{error:{code:'REVISION_CONFLICT',message:'Đề tài đã được cập nhật ở phiên khác.'}}}):route.continue());
  try{
    await page.goto(`/#/campaigns/${c.campaignId}?tab=students`);await page.getByRole('button',{name:/INT3132 ·/}).click();await page.getByRole('button',{name:/Đề tài/}).click();const topic=page.getByRole('region',{name:'Đề tài',exact:true});if(await topic.getByRole('button',{name:'Đổi tên đề tài',exact:true}).count())await topic.getByRole('button',{name:'Đổi tên đề tài',exact:true}).click();
    await topic.getByRole('textbox',{name:'Tên đề tài',exact:true}).fill('Tên đề tài phải được giữ khi lưu lỗi.');await topic.getByRole('button',{name:'Gửi GVHD duyệt',exact:true}).click();await expect(page.getByRole('alert')).toContainText('phiên khác');await expect(topic.getByRole('textbox',{name:'Tên đề tài',exact:true})).toHaveValue('Tên đề tài phải được giữ khi lưu lỗi.');expect(errors).toEqual([]);
  }finally{await context.close();}
});

test('legacy report screens render once and honor canonical course, lecturer and search filters', async ({ browser }) => {
  const { page, context, classes, errors } = await session(browser, 'admin');
  const c = classes.find(c => c.legacy && c.courseCode === 'INT4002');
  try {
    await context.route(/\/api\/admin\/reports\/final(?:\?.*)?$/,  route => route.fulfill({ json: [
      { user_id: 300, student_id: '23029901', student_name: 'Sinh viên TT Một', email: '23029901@vnu.edu.vn', course_code: 'Thực tập Doanh nghiệp INT4002', status: 'missing', primary_advisors: 'TS. Alpha' },
      { user_id: 301, student_id: '23029902', student_name: 'Sinh viên TT Hai', email: '23029902@vnu.edu.vn', course_code: 'Thực tập Chuyên ngành INT3508', status: 'missing', primary_advisors: 'TS. Beta' },
    ] }));
    await page.goto(`/#/campaigns/${c.campaignId}?tab=reports&courseCode=INT4002&lecturerId=1&q=23029901`);
    await expect(page.getByRole('cell').filter({ hasText: 'Sinh viên TT Một' })).toHaveCount(1);
    await expect(page.getByRole('cell').filter({ hasText: 'Sinh viên TT Hai' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Danh sách hồ sơ' })).toHaveCount(0);
    await page.screenshot({ animations: 'disabled', path: `${screenshots}/restored-legacy-reports.png`, fullPage: true });
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('an administrator who teaches can switch to assigned records and return to administration', async ({ browser }) => {
  const { page, context, classes, errors } = await session(browser, 'admin');
  const p = classes.find(c => c.courseCode === 'INT3132').campaignId;
  try {
    await page.goto(`/#/campaigns/${p}`);
    await page.getByRole('link', { name: 'Trang Giảng viên', exact: true }).click();
    await expect(page).toHaveURL(/view=lecturer/);
    await expect(page.getByRole('heading', { name: 'Danh sách sinh viên' })).toBeVisible();
    await expect(page.getByText('Sinh viên Bình',{exact:true})).toHaveCount(2);
    await expect(page.getByText('Sinh viên An',{exact:true})).toHaveCount(0);
    await feature(page, 'grades'); await expect(page).toHaveURL(/view=lecturer/);
    await page.getByRole('link', { name: 'Trang Quản trị', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Tổng quan Quản trị' })).toBeVisible();
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('visual references and restored role pages fit desktop and mobile', async ({ browser }) => {
  for (const role of ['admin', 'lecturer', 'student'] as const) {
    const { page, context, classes, errors } = await session(browser, role);
    try {
      await context.route('**/api/admin/dashboard-stats', route => route.fulfill({ json: { registeredCount: 6, confirmedCount: 3, reportCount: 2, gradedCount: 1 } }));
      await context.route('**/api/lecturer/students', route => route.fulfill({ json: [] }));
      await context.route('**/api/lecturer/grades', route => route.fulfill({ json: [] }));
      await context.route('**/api/settings/campaign', route => route.fulfill({ json: {} }));
      await context.route('**/api/companies', route => route.fulfill({ json: [] }));
      await context.route('**/api/registrations/my', route => route.fulfill({ json: [] }));
      await context.route('**/api/internships/final/my', route => route.fulfill({ json: null }));
      const p = classes.find(c => c.courseCode === 'INT3132').campaignId;
      for (const mobile of [false, true]) {
        await page.setViewportSize(mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 });
        await page.goto(`/__academic_preview/baseline?role=${role}`); await expect(page.locator(role === 'student' ? 'h3' : 'h1').first()).toBeVisible();
        await page.screenshot({ animations: 'disabled', path: `${screenshots}/reference-726271c-${role}-${mobile ? 'mobile' : 'desktop'}.png`, fullPage: true });
        // The fixture baseline stores a legacy user for the old student page; restore the actual role session.
        const data = await (await context.request.get(`${previewOrigin}/__academic_preview/session?role=${role}`)).json();
        await page.evaluate(data => { localStorage.setItem('token', data.token); localStorage.setItem('user', JSON.stringify(data.user)); }, data);
        await page.goto(`/#/campaigns/${p}`);
        await expect(page.getByRole('heading', { name: role === 'admin' ? 'Tổng quan Quản trị' : role === 'lecturer' ? 'Danh sách sinh viên' : 'Hồ sơ', exact: true })).toBeVisible();
        if (role === 'student') {
          await page.getByRole('button', { name: /^INT3132 ·/ }).click();
          await expect(page.getByRole('button', { name: /Đề tài/ })).toBeVisible();
        }
        await page.screenshot({ animations: 'disabled', path: `${screenshots}/restored-${role}-${mobile ? 'mobile' : 'desktop'}.png`, fullPage: true });
        if (role === 'student') {
          await page.getByRole('button', { name: /Đề tài/ }).click();
          await expect(page.getByRole('heading', { name: 'Khai báo và duyệt đề tài', exact: true })).toBeVisible();
          await page.screenshot({ animations: 'disabled', path: `${screenshots}/restored-student-topic-${mobile ? 'mobile' : 'desktop'}.png`, fullPage: true });
          await page.getByRole('button', { name: /Nộp báo cáo/ }).click();
          await expect(page.getByRole('region', { name: 'Báo cáo, slide và video', exact: true })).toBeVisible();
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        if(role==='lecturer'&&mobile){await expect(page.getByRole('columnheader',{name:'Đề tài',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Nhập điểm',exact:true})).toHaveCount(0);}
      }
      expect(errors).toEqual([]);
    } finally { await context.close(); }
  }
});

test('admin creates semester/classes and previews balanced reviewers', async ({ browser }) => {
  const { page, context, classes, errors, token } = await session(browser, 'admin');
  const calls:string[]=[];page.on('request',r=>{if(r.method()==='POST'&&r.url().includes('reviewer'))calls.push(r.url());});
  try {
    await page.goto('/#/classes'); await expect(page.getByRole('heading', { name: /Trang chủ|Học kỳ và nhóm môn/ })).toBeVisible();
    await page.getByRole('button', { name: 'Quản lý học kỳ / nhóm môn' }).click();
    await page.getByLabel('Năm bắt đầu').fill('2028'); await page.getByRole('button', { name: 'Tạo học kỳ', exact: true }).click();
    await expect(page.getByLabel('Học kỳ', { exact: true }).first()).toHaveValue('2028-2029-1');
    await page.getByRole('button', { name: 'Tạo lớp nháp', exact: true }).click(); await expect(page.getByRole('heading', { name: 'Thực tập', exact: true })).toBeVisible();
    const target = classes.find(c => c.courseCode === 'INT3132'); await page.goto(`/#/classes/${target.id}`);
    await feature(page, 'assignments'); const trigger=page.getByRole('button',{name:'Phân công GV nhận xét',exact:true});await expect(trigger).toBeVisible();expect(calls).toEqual([]);
    const auth={Authorization:`Bearer ${token}`};const reviewers=async()=>{const r=await context.request.get(`${previewOrigin}/api/campaigns/${target.campaignId}/enrollments`,{headers:auth});return(await r.json()).items.flatMap(e=>e.assignments.filter(a=>a.role==='reviewer')).length;};
    const before=await reviewers();await trigger.click();await expect(page.getByText('Cùng bộ môn').first()).toBeVisible();await expect(page.getByText('Đối soát cân bằng theo giảng viên',{exact:false})).toBeVisible();expect(calls).toHaveLength(1);expect(await reviewers()).toBe(before);
    await page.screenshot({animations:'disabled',path:`${screenshots}/manual-reviewer-preview-desktop.png`,fullPage:true});
    await page.setViewportSize({width:390,height:844});expect((await page.getByRole('dialog',{name:'Phân công GV nhận xét'}).boundingBox())!.width).toBeLessThanOrEqual(390);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({animations:'disabled',path:`${screenshots}/manual-reviewer-preview-mobile.png`,fullPage:true});await page.setViewportSize({width:1440,height:1000});
    await page.keyboard.press('Escape');await expect(page.getByRole('dialog')).toHaveCount(0);expect(await reviewers()).toBe(before);await expect(trigger).toBeFocused();
    await trigger.click();await expect(page.getByText('Cùng bộ môn').first()).toBeVisible();expect(calls).toHaveLength(2);await page.getByRole('button',{name:'Xác nhận phân công',exact:true}).click();
    await expect(page.getByText(/Đã phân công 6 sinh viên/)).toBeVisible();
    await mkdir(screenshots, { recursive: true }); await page.screenshot({ animations: 'disabled', path: `${screenshots}/reviewer-preview.png`, fullPage: true });
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('student submits PDF/Drive bundle; two lecturers grade; student receives no numerical scores', async ({ browser }) => {
  const sessions: BrowserContext[] = [];
  try {
    const sv = await session(browser, 'student'); sessions.push(sv.context); const c = sv.classes.find(c => c.courseCode === 'INT3132');
    await sv.page.goto(`/#/classes/${c.id}`); await expect(sv.page.getByRole('heading', { name: 'Sinh viên An', exact: true })).toBeVisible();
    await sv.page.locator('input[name=pdf]').setInputFiles({ name: 'bao-cao.pdf', mimeType: 'application/pdf', buffer: pdf() });
    await sv.page.getByRole('textbox', { name: 'Link Google Drive slide', exact: true }).fill('https://docs.google.com/presentation/d/academic-slide/edit');
    await sv.page.getByRole('textbox', { name: 'Link Google Drive video demo', exact: true }).fill('https://drive.google.com/file/d/academic-demo/view');
    await sv.page.getByRole('button', { name: 'Xác nhận nộp bài', exact: true }).click(); await expect(sv.page.getByText('Đã hoàn tất nộp', { exact: true })).toBeVisible();
    for (const [role, score] of [['lecturer', '8'], ['reviewer', '8.5']] as const) {
      const gv = await session(browser, role); sessions.push(gv.context); await gv.page.goto(`/#/classes/${c.id}`);
      await feature(gv.page,'grades');await gv.page.getByRole('row').filter({hasText:'24020001'}).first().getByRole('button',{name:'Sinh viên An',exact:true}).click();
      await gv.page.getByRole('spinbutton',{name:`Điểm ${role==='lecturer'?'GVHD':'GVNX'}`,exact:true}).fill(score);await gv.page.getByRole('textbox',{name:'Nhận xét chấm điểm',exact:true}).fill('Đáp ứng yêu cầu của học phần.');
      await gv.page.getByRole('button',{name:'Lưu điểm',exact:true}).click();await expect(gv.page.getByText('Đã lưu điểm về Khoa.',{exact:true})).toBeVisible();
      if (role === 'reviewer') { await expect(gv.page.getByText('8.2', { exact: true }).last()).toBeVisible(); await gv.page.screenshot({ animations: 'disabled', path: `${screenshots}/lecturer-grading.png`, fullPage: true }); }
      expect(gv.errors).toEqual([]);
    }
    await sv.page.getByRole('button', { name: 'Tải lại', exact: true }).click(); await expect(sv.page.getByText('Tổng kết:', { exact: false })).toHaveCount(0);
    const response = await sv.context.request.get(`${previewOrigin}/api/classes/${c.id}`, { headers: { Authorization: `Bearer ${sv.token}` } }); const body = await response.json();
    expect(body.enrollments[0]).not.toHaveProperty('evaluations'); expect(body.enrollments[0]).not.toHaveProperty('finalScore');
    await sv.page.screenshot({ animations: 'disabled', path: `${screenshots}/student-submission.png`, fullPage: true }); expect(sv.errors).toEqual([]);
  } finally { for (const context of sessions) await context.close(); }
});

test('admin locks and reopens from the grading workspace without mixing evaluations',async({browser})=>{
 const {page,context,classes,errors}=await session(browser,'admin'),c=classes.find(c=>c.courseCode==='INT3132');
 try{
  await page.goto(`/#/classes/${c.id}`);await feature(page,'grades');await page.getByRole('row').filter({hasText:'24020001'}).first().getByRole('button',{name:'Sinh viên An',exact:true}).click();
  await page.getByText('Khóa điểm / Mở lại bài',{exact:true}).click();
  for(const [button,status]of [['Khóa điểm','Đã khóa'],['Mở khóa điểm','Đã nộp điểm']]){
   await page.getByRole('textbox',{name:'Lý do khóa hoặc mở khóa',exact:true}).fill('Đối soát');await page.getByRole('button',{name:button,exact:true}).click();await expect(page.getByText('Tổng kết:',{exact:false})).toContainText(status);
  }
  await page.getByLabel('Hạn nộp lại',{exact:true}).fill('2099-01-01T17:00');await page.getByRole('textbox',{name:'Lý do mở lại bài',exact:true}).fill('Cập nhật báo cáo');await page.getByRole('button',{name:'Mở lại bài',exact:true}).click();await expect(page.getByText('Tổng kết:',{exact:false})).toContainText('Chưa có điểm');
  await expect(page.getByRole('combobox',{name:'Phiên bản báo cáo'})).toContainText('Phiên bản 3');expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('mobile class navigation and submission form fit the viewport', async ({ browser }) => {
  const { page, context, classes, errors } = await session(browser, 'student', true);
  try {
    await page.goto('/#/classes'); await expect(page.getByRole('heading', { name: /Trang chủ|Học kỳ và nhóm môn/ })).toBeVisible();
    await page.screenshot({ animations: 'disabled', path: `${screenshots}/mobile-classes.png`, fullPage: true });
    await page.goto(`/#/classes/${classes.find(c => c.courseCode === 'INT3131').id}`); await expect(page.getByRole('heading', { name: 'Sinh viên An', exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ animations: 'disabled', path: `${screenshots}/mobile-submission.png`, fullPage: true }); expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('class chat attachments, retraction, questions and website notices work in the browser', async ({ browser }) => {
  const sv = await session(browser, 'student'); const admin = await session(browser, 'admin'); const c = sv.classes.find(c => c.courseCode === 'INT3132');
  try {
    await sv.page.goto(`/#/classes/${c.id}`); await feature(sv.page,'chat');
    await sv.page.getByPlaceholder('Nhập tin nhắn...', { exact: true }).fill('Nhờ thầy xem tài liệu đính kèm.'); await sv.page.locator('input[type=file]').setInputFiles({ name: 'tai-lieu.pdf', mimeType: 'application/pdf', buffer: pdf() });
    await sv.page.getByRole('button', { name: 'Gửi', exact: true }).click(); await expect(sv.page.getByText('tai-lieu.pdf', { exact: true })).toBeVisible(); const attachment = sv.page.getByRole('button', { name: 'Tải file', exact: true }); await expect(attachment).toBeVisible();
    const downloadEvent = sv.page.waitForEvent('download'); await attachment.click(); expect((await downloadEvent).suggestedFilename()).toBe('tai-lieu.pdf');
    sv.page.once('dialog', dialog => dialog.accept()); await sv.page.getByRole('button', { name: 'Thu hồi', exact: true }).click(); await expect(sv.page.getByText('Tin nhắn đã được thu hồi.', { exact: true })).toBeVisible();
    await feature(sv.page,'questions'); await sv.page.getByPlaceholder('Nhập nội dung thắc mắc hoặc câu hỏi cần giải đáp...', { exact: true }).fill('Slides cần quyền truy cập thế nào?'); await sv.page.getByRole('button', { name: 'Gửi câu hỏi', exact: true }).click(); await expect(sv.page.getByText('Câu hỏi đã được gửi đến Khoa và đang chờ phản hồi.', { exact: true })).toBeVisible();
    await admin.page.goto(`/#/classes/${c.id}`); await feature(admin.page, 'questions'); await admin.page.getByPlaceholder('Nhập câu trả lời của Khoa...', { exact: true }).fill('Cấp quyền xem cho GVHD và GVNX.'); await admin.page.getByRole('button', { name: 'Lưu câu trả lời', exact: true }).click(); await expect(admin.page.getByRole('button', { name: 'Cập nhật trả lời', exact: true })).toBeVisible();
    await feature(admin.page, 'announcements'); await admin.page.getByLabel('Tiêu đề thông báo', { exact: true }).fill('Hướng dẫn quyền Drive'); await admin.page.getByLabel('Nội dung thông báo', { exact: true }).fill('Kiểm tra quyền truy cập trước khi nộp.'); await admin.page.getByRole('button', { name: 'Xem trước người nhận', exact: true }).click(); await expect(admin.page.getByText('Kiểm tra trước khi gửi · 3 người nhận', { exact: true })).toBeVisible(); await admin.page.getByRole('button', { name: 'Xác nhận gửi thông báo', exact: true }).click(); await expect(admin.page.getByText('Đã tạo thông báo thành công cho 3 người nhận.', { exact: true })).toBeVisible();
    expect(sv.errors).toEqual([]); expect(admin.errors).toEqual([]);
  } finally { await sv.context.close(); await admin.context.close(); }
});

test('campaign workspace manages eight classes and exports exactly the selected class', async ({ browser }) => {
  const { context, page, token, classes, errors } = await session(browser, 'admin'); const a = classes.find(c => c.courseCode === 'INT3132');
  const auth = { Authorization: `Bearer ${token}` };
  try {
    for (const courseCode of ['INT3132', 'INT3131']) for (const section of ['2', '3', '4']) {
      const r = await context.request.post(`${previewOrigin}/api/admin/classes`, { headers: auth, data: { semesterId: a.semesterId, courseCode, section } }); expect(r.status()).toBe(200);
    }
    await page.goto(`/#/campaigns/${a.campaignId}?tab=students`); await expect(page.getByTestId('campaign-chrome')).not.toContainText('8 lớp');
    await expect(page.getByText('Sinh viên An',{exact:true})).toHaveCount(2);
    await applyFilters(page, {'Lớp học phần': a.id}); await expect(page.getByText('Sinh viên An',{exact:true})).toHaveCount(1);
    const pending = page.waitForEvent('download'); await page.getByRole('combobox',{name:'Xuất XLSX',exact:true}).selectOption('student-list');
    const file = await pending; const wb = XLSX.read(await readFile((await file.path())!), { type: 'buffer' }); const exported = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]) as any[];
    expect(exported).toHaveLength(3); expect(exported.every(r => r['Lớp học phần'] === a.code)).toBe(true);
    const meta = await (await context.request.get(`${previewOrigin}/api/campaigns/${a.campaignId}`, { headers: auth })).json();
    const changed = await context.request.put(`${previewOrigin}/api/admin/campaigns/${a.campaignId}/settings`, { headers: auth, data: { expectedRevision: meta.campaign.revision, settings: { plan: 'Kế hoạch chung tám lớp' } } }); expect(changed.status()).toBe(200);
    const b = classes.find(c => c.courseCode === 'INT3131'); const other = await (await context.request.get(`${previewOrigin}/api/classes/${b.id}`, { headers: auth })).json(); expect(other.class.settings.plan).toBe('Kế hoạch chung tám lớp');
    expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('student selects two course records and adviser chat is shared across their classes', async ({ browser }) => {
  const sv = await session(browser, 'student'); const gv = await session(browser, 'lecturer'); const p = sv.classes.find(c => c.courseCode === 'INT3132').campaignId;
  try {
    await sv.page.goto(`/#/campaigns/${p}`); await expect(sv.page.getByRole('button', { name: /INT3132 · INT3132 1/ })).toBeVisible(); await expect(sv.page.getByRole('button', { name: /INT3131 · INT3131 1/ })).toBeVisible();
    await sv.page.getByRole('button', { name: /INT3131 · INT3131 1/ }).click(); await expect(sv.page.getByRole('heading', { name: 'Sinh viên An', exact: true })).toBeVisible();
    await sv.page.goto('/#/chat'); await expect(sv.page).toHaveURL(new RegExp(`/campaigns/${p}\\?tab=chat`)); await sv.page.getByRole('button', { name: /^Nhóm của TS. Alpha/ }).click();
    await sv.page.getByPlaceholder('Nhập tin nhắn...', { exact: true }).fill('Trao đổi chung cả hai lớp của thầy Alpha.'); await sv.page.getByRole('button', { name: 'Gửi', exact: true }).click(); await expect(sv.page.getByText('Trao đổi chung cả hai lớp của thầy Alpha.', { exact: true })).toBeVisible();
    const b = gv.classes.find(c => c.courseCode === 'INT3131'); await gv.page.goto(`/#/classes/${b.id}`); await feature(gv.page, 'chat'); await gv.page.getByRole('button', { name: /^Nhóm sinh viên hướng dẫn/ }).click();
    await expect(gv.page.getByText('Trao đổi chung cả hai lớp của thầy Alpha.', { exact: true })).toBeVisible(); expect(sv.errors).toEqual([]); expect(gv.errors).toEqual([]);
  } finally { await sv.context.close(); await gv.context.close(); }
});

test('switching campaigns revokes PDF cache and checks permission again on return', async ({ browser }) => {
  const { page, context, classes, errors } = await session(browser, 'admin'); const c = classes.find(c => c.courseCode === 'INT3132');
  await context.addInitScript(() => { (window as any).__revoked = []; const revoke = URL.revokeObjectURL.bind(URL); URL.revokeObjectURL = value => { (window as any).__revoked.push(value); revoke(value); }; });
  const requests: number[] = []; page.on('response', r => { if (/\/submissions\/[^/]+\/view$/.test(r.url())) requests.push(r.status()); });
  try {
    await page.goto(`/#/classes/${c.id}`); await openReport(page);
    const viewer = page.locator('iframe[title="Báo cáo bao-cao.pdf"]'); await expect(viewer).toBeVisible(); const oldUrl = await viewer.getAttribute('src');
    await page.goto('/#/campaigns/2028-2029-1:internship'); await expect(page.getByRole('heading', { name: 'Tổng quan Quản trị', exact: true })).toBeVisible();
    expect(await page.evaluate(url => (window as any).__revoked.includes(url), oldUrl)).toBe(true);
    await page.goto(`/#/classes/${c.id}`); await openReport(page); await expect(viewer).toBeVisible();
    expect(await viewer.getAttribute('src')).not.toBe(oldUrl); expect(requests).toEqual([200, 200]); expect(errors).toEqual([]);
  } finally { await context.close(); }
});

test('student topics stay pending until primary adviser saves approval inline; resubmission remains required',async({browser})=>{
 const sv=await session(browser,'student'),gv=await session(browser,'lecturer'),c=sv.classes.find(c=>c.courseCode==='INT3131');
 try{
  await sv.page.goto(`/#/classes/${c.id}`);await sv.page.getByRole('button',{name:/Đề tài/}).click();await expect(sv.page.getByRole('region',{name:'Đề tài'})).toBeVisible();if(await sv.page.getByRole('button',{name:'Đổi tên đề tài',exact:true}).count())await sv.page.getByRole('button',{name:'Đổi tên đề tài',exact:true}).click();await sv.page.getByRole('textbox',{name:'Tên đề tài',exact:true}).fill('Đề tài chờ duyệt');await sv.page.getByRole('button',{name:'Gửi GVHD duyệt',exact:true}).click();await sv.page.getByRole('button',{name:/Nộp báo cáo/}).click();await expect(sv.page.locator('input[name=pdf]')).toBeDisabled();
  await gv.page.goto(`/#/classes/${c.id}`);const row=gv.page.getByRole('row').filter({hasText:'24020001'});await expect(row.getByText(/Pending · Chờ GVHD duyệt/)).toBeVisible();await row.getByRole('button',{name:'Duyệt đề tài',exact:true}).click();await expect(row.getByText('Đã duyệt',{exact:true})).toBeVisible();
  await expect(row.getByRole('button',{name:'Sửa và duyệt',exact:true})).toHaveCount(0);await row.getByRole('button',{name:'Sửa đề tài',exact:true}).click();await expect(row.getByRole('button',{name:'Lưu',exact:true})).toBeDisabled();await row.getByRole('textbox',{name:'Đề tài 24020001',exact:true}).fill('Đề tài GVHD sửa');await row.getByRole('button',{name:'Lưu',exact:true}).click();await expect(row.getByRole('textbox',{name:'Đề tài 24020001',exact:true})).toHaveValue('Đề tài GVHD sửa');await expect(row.getByRole('button',{name:'Lưu',exact:true})).toBeDisabled();await expect(row.getByText('Đã duyệt',{exact:true})).toBeVisible();
  await gv.page.setViewportSize({width:390,height:844});expect(await gv.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await sv.page.reload();await expect(sv.page.locator('input[name=pdf]')).toBeEnabled();await sv.page.locator('input[name=pdf]').setInputFiles({name:'topic.pdf',mimeType:'application/pdf',buffer:pdf()});await sv.page.getByRole('textbox',{name:'Link Google Drive slide',exact:true}).fill('https://docs.google.com/presentation/d/topic-slide/edit');await sv.page.getByRole('textbox',{name:'Link Google Drive video demo',exact:true}).fill('https://drive.google.com/file/d/topic-demo/view');await sv.page.getByRole('button',{name:'Xác nhận nộp bài',exact:true}).click();
  await sv.page.getByRole('button',{name:/Đề tài/}).click();await sv.page.getByRole('button',{name:'Đổi tên đề tài',exact:true}).click();await sv.page.getByRole('textbox',{name:'Tên đề tài',exact:true}).fill('Đề tài sau nộp');await sv.page.getByRole('button',{name:'Gửi GVHD duyệt',exact:true}).click();await expect(sv.page.getByRole('region',{name:'Đề tài'})).toContainText('Cần nộp lại theo đề tài mới');
  await gv.page.reload();await row.getByRole('button',{name:'Duyệt đề tài',exact:true}).click();await expect(row.getByText('Đã duyệt',{exact:true})).toBeVisible();await sv.page.reload();await sv.page.getByRole('button',{name:'Xác nhận nộp bài',exact:true}).click();await sv.page.getByRole('button',{name:/Đề tài/}).click();await expect(sv.page.getByRole('region',{name:'Đề tài'})).not.toContainText('Cần nộp lại');expect(sv.errors).toEqual([]);expect(gv.errors).toEqual([]);
 }finally{await sv.context.close();await gv.context.close();}
});

test('Vietnamese search waits for composition, keeps the caret and applies once in project and legacy lists', async ({browser}) => {
  for (const legacy of [false,true]) {
    const {page,context,classes,errors}=await session(browser,'admin');
    const c=classes.find(c=>legacy?c.legacy:c.courseCode==='INT3132');const calls:URL[]=[];
    if(legacy) await context.route(/\/api\/admin\/advisor-assignments(?:\?.*)?$/,route=>{
      const q=new URL(route.request().url()).searchParams;calls.push(new URL(route.request().url()));
      return route.fulfill({json:{items:[{user_id:300,student_id:'23029901',student_name:'Nguyễn Thị Ánh',course_code:'INT4002',internship_place:'Trường Đại học Công nghệ'}],lecturers:[],total:1,studentCount:1,page:Number(q.get('page')||1),limit:25,totalPages:1}});
    });
    else page.on('request',r=>{if(r.url().includes('/enrollments?'))calls.push(new URL(r.url()));});
    try {
      await page.goto(`/#/campaigns/${c.campaignId}?tab=${legacy?'assignments':'students'}&page=2`);
      await expect(page.getByRole('columnheader',{name:legacy?'Phân công':'Đề tài',exact:true})).toBeVisible();
      const input=page.getByLabel('Tìm sinh viên',{exact:true});await input.evaluate(el=>el.setAttribute('data-search-node','original'));
      const initial=calls.length,oldUrl=page.url(),history=await page.evaluate(()=>window.history.length);
      await input.focus();await input.dispatchEvent('compositionstart');await input.fill(legacy?'Nguye':'Bi');
      await page.waitForTimeout(400);expect(calls).toHaveLength(initial);expect(page.url()).toBe(oldUrl);await expect(input).toBeFocused();
      const value=legacy?'Nguyễn Thị Ánh':'Bình';await input.fill(value);await input.dispatchEvent('compositionend',{data:value});
      await expect.poll(()=>calls.length).toBe(initial+1);await expect(input).toHaveValue(value);await expect(input).toBeFocused();await expect(input).toHaveAttribute('data-search-node','original');
      expect(calls.at(-1)!.searchParams.get('q')).toBe(value);expect(calls.at(-1)!.searchParams.get('page')||'1').toBe('1');expect(await page.evaluate(()=>window.history.length)).toBe(history);
      await expect(page.getByRole('cell').filter({hasText:legacy?'Nguyễn Thị Ánh':'Sinh viên Bình'})).not.toHaveCount(0);
      // Edit the middle of accented text after the request has finished; the same
      // focused input and selection must survive URL acknowledgement and rendering.
      await input.evaluate((el:HTMLInputElement)=>el.setSelectionRange(1,1));await page.keyboard.insertText('Đ');
      await expect(input).toHaveValue(value.slice(0,1)+'Đ'+value.slice(1));await expect(input).toBeFocused();
      await page.waitForTimeout(400);await expect(input).toBeFocused();expect(await input.evaluate((el:HTMLInputElement)=>el.selectionStart)).toBe(2);expect(errors).toEqual([]);
    } finally {await context.close();}
  }
});

test('list navigation retains its search node while a lazy screen loads and merges pending text with filters',async({browser})=>{
  const {page,context,classes,errors}=await session(browser,'admin');const c=classes.find(c=>c.legacy),calls:URL[]=[];
  let release:()=>void=()=>{},started:()=>void=()=>{};const gate=new Promise<void>(resolve=>release=resolve),loading=new Promise<void>(resolve=>started=resolve);
  await context.route(/\/src\/features\/admin\/pages\/FinalReportAdmin\.tsx(?:\?.*)?$/,async route=>{started();await gate;await route.continue();});
  for(const endpoint of ['advisor-assignments','reports/final'])await context.route(new RegExp('/api/admin/'+endpoint+'(?:\\?.*)?$'),route=>{
    const q=new URL(route.request().url()).searchParams;calls.push(new URL(route.request().url()));
    return route.fulfill({json:{items:[{user_id:300,student_id:'23029901',student_name:'Nguyễn Thị Ánh',course_code:'INT4002',report_status:'missing'}],lecturers:[],total:1,studentCount:1,page:1,limit:25,totalPages:1,summary:{report_missing:1}}});
  });
  try {
    await page.goto(`/#/campaigns/${c.campaignId}?tab=assignments`);await expect(page.getByRole('columnheader',{name:'Phân công',exact:true})).toBeVisible();
    const input=page.getByLabel('Tìm sinh viên',{exact:true});await input.evaluate(el=>el.setAttribute('data-search-node','original'));
    await input.fill('Nguyễn');await feature(page,'reports');await loading;
    await expect(page.getByTestId('campaign-chrome')).toBeVisible();await expect(input).toBeVisible();await expect(input).toHaveAttribute('data-search-node','original');await expect(input).toHaveValue('Nguyễn');
    release();await expect(page.getByRole('columnheader',{name:'Báo cáo PDF',exact:true})).toBeVisible();
    expect(calls.filter(u=>u.pathname.endsWith('/reports/final'))).toHaveLength(1);expect(calls.at(-1)!.searchParams.get('q')).toBe('Nguyễn');
    const before=calls.length;await page.getByRole('button',{name:/^Bộ lọc/}).click();const filters=page.getByRole('dialog',{name:'Bộ lọc danh sách'});await filters.getByLabel('Học phần',{exact:true}).selectOption('INT4002');
    await input.fill('Nguyễn Thị Ánh');await filters.getByRole('button',{name:'Áp dụng',exact:true}).click();
    await expect.poll(()=>calls.length).toBe(before+1);expect(calls.at(-1)!.searchParams.get('q')).toBe('Nguyễn Thị Ánh');expect(calls.at(-1)!.searchParams.get('courseCode')).toBe('INT4002');
    await page.goBack();await expect(page).toHaveURL(/tab=reports/);await expect(input).toHaveValue('Nguyễn');
    await page.goBack();await expect(page).toHaveURL(/tab=assignments/);await expect(input).toHaveValue('');await expect(input).toHaveAttribute('data-search-node','original');
    await page.goForward();await expect(page).toHaveURL(/tab=reports/);await expect(input).toHaveValue('Nguyễn');expect(errors).toEqual([]);
  } finally {release();await context.close();}
});

test('functions load on demand, revisit with ETag, debounce searches and export without refreshing the group', async ({ browser }) => {
  const {page,context,classes,errors}=await session(browser,'admin'); const c=classes.find(c=>c.courseCode==='INT3132');
  const calls:{url:string;tag?:string;control?:string;status?:number}[]=[];
  page.on('request',r=>{if(r.url().includes('/api/'))calls.push({url:r.url(),tag:r.headers()['if-none-match'],control:r.headers()['cache-control']});});
  const listResponses:number[]=[];page.on('response',r=>{if(r.url().includes(`/campaigns/${c.campaignId}/enrollments`))listResponses.push(r.status());});
  try {
    await page.goto(`/#/campaigns/${c.campaignId}`);await expect(page.getByRole('heading',{name:'Tổng quan Quản trị'})).toBeVisible();
    expect(calls.some(r=>/\/enrollments|\/submissions|chat-context|\/questions|import/.test(r.url))).toBe(false);
    await page.getByRole('region',{name:'Chức năng quản lý'}).getByRole('button',{name:/^Kế hoạch/}).click();
    await expect(page.getByRole('heading',{name:'Cài đặt Kế hoạch',exact:true})).toBeVisible();
    await feature(page,'settings');await expect(page.getByRole('heading',{name:'Thiết lập',exact:true})).toBeVisible();
    expect(calls.some(r=>/\/enrollments|\/submissions|chat-context|\/questions|import/.test(r.url))).toBe(false);
    await feature(page,'students');await expect(page.getByText('Sinh viên An',{exact:true})).toHaveCount(2);
    expect(listResponses).toEqual([200]);const first=calls.find(r=>r.url.includes('/enrollments?'))!;expect(new URL(first.url).searchParams.get('projection')).toBe('student-list');
    await feature(page,'plan');await expect(page.getByRole('heading',{name:'Kế hoạch',exact:true})).toBeVisible();await feature(page,'students');await expect.poll(()=>listResponses.length).toBe(2);expect(listResponses[1]).toBe(304);
    expect(calls.filter(r=>r.url.includes('/enrollments?')&&r.tag).at(-1)!.control).toBe('max-age=0');
    const beforeSearch=calls.filter(r=>r.url.includes('/enrollments?')).length;
    await page.getByLabel('Tìm sinh viên',{exact:true}).fill('2402');await page.getByLabel('Tìm sinh viên',{exact:true}).fill('24020001');
    await expect.poll(()=>calls.filter(r=>r.url.includes('/enrollments?')).length).toBe(beforeSearch+1);
    expect(new URL(calls.filter(r=>r.url.includes('/enrollments?')).at(-1)!.url).searchParams.get('q')).toBe('24020001');
    const beforeExport=calls.length;const downloaded=page.waitForEvent('download');await page.getByRole('combobox',{name:'Xuất XLSX',exact:true}).selectOption('student-list');await downloaded;
    expect(calls.slice(beforeExport).filter(r=>r.url.includes('/api/campaigns/')).every(r=>r.url.includes('/exports/'))).toBe(true);
    const beforeReload=calls.length;await page.getByRole('button',{name:'Tải lại',exact:true}).click();await expect.poll(()=>calls.slice(beforeReload).some(r=>r.url.includes('/enrollments?'))).toBe(true);
    expect(calls.slice(beforeReload).filter(r=>r.url.includes('/enrollments?')).every(r=>!r.tag)).toBe(true);
    const beforeF5=calls.length;await page.reload();await expect(page.getByRole('columnheader',{name:'GVHD/Đồng HD'})).toBeVisible();
    await expect.poll(()=>calls.slice(beforeF5).some(r=>r.url.includes('/enrollments?'))).toBe(true);
    expect(calls.slice(beforeF5).filter(r=>r.url.includes('/enrollments?')).every(r=>!r.tag)).toBe(true);expect(errors).toEqual([]);
  } finally {await context.close();}
});

test('legacy pagination exports every filtered result and does not load campaign enrollments',async({browser})=>{
  const {page,context,classes,errors}=await session(browser,'admin');const c=classes.find(c=>c.legacy);
  const source=Array.from({length:127},(_,i)=>({user_id:9000+i,student_id:String(22029000+i),student_name:`Sinh viên đối soát ${i}`,email:`22029${i}@vnu.edu.vn`,class_name:'K67',course_code:'Thực tập Doanh nghiệp INT4002',report_status:'missing'}));
  const sizes:number[]=[];const academicCalls:string[]=[];
  await context.route(/\/api\/admin\/reports\/final(?:\?.*)?$/,route=>{const q=new URL(route.request().url()).searchParams;const page=Number(q.get('page')||1),limit=Number(q.get('limit')||25);sizes.push(limit);return route.fulfill({json:{items:source.slice((page-1)*limit,page*limit),total:127,studentCount:127,page,limit,totalPages:Math.ceil(127/limit),summary:{report_missing:127}}});});
  page.on('request',r=>{if(r.url().includes('/enrollments'))academicCalls.push(r.url());});
  try{
    await page.goto(`/#/campaigns/${c.campaignId}?tab=reports`);await expect(page.getByRole('cell').filter({hasText:'Sinh viên đối soát'})).toHaveCount(25);expect(sizes).toEqual([25]);expect(academicCalls).toEqual([]);
    const pending=page.waitForEvent('download');await page.getByRole('button',{name:/^Xuất XLSX/}).click();const file=await pending;
    const wb=XLSX.read(await readFile((await file.path())!),{type:'buffer'});expect(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]])).toHaveLength(127);expect(sizes).toEqual([25,100,100]);expect(errors).toEqual([]);
  }finally{await context.close();}
});

test('a successful save invalidates the active function in another browser tab',async({browser})=>{
  const {page,context,classes,errors}=await session(browser,'admin');const p=classes.find(c=>c.courseCode==='INT3132').campaignId;const editor=await context.newPage();
  try{
    await page.goto(`/#/campaigns/${p}?tab=plan`);await expect(page.getByRole('heading',{name:'Kế hoạch',exact:true})).toBeVisible();
    await editor.goto(`/#/campaigns/${p}?tab=plan-editor`);await editor.locator('textarea').fill('Kế hoạch đồng bộ giữa hai tab nghiệm thu');
    editor.on('dialog',dialog=>dialog.accept());await editor.getByRole('button',{name:'Lưu kế hoạch',exact:true}).click();
    await expect(page.getByText('Kế hoạch đồng bộ giữa hai tab nghiệm thu',{exact:true})).toBeVisible();expect(errors).toEqual([]);
  }finally{await context.close();}
});

test('original admin cards and dedicated content editors remain functional inside their campaign',async({browser})=>{
  const {page,context,classes,token,errors}=await session(browser,'admin');const legacy=classes.find(c=>c.legacy),project=classes.find(c=>c.courseCode==='INT3132');
  const calls:string[]=[];page.on('request',r=>{if(r.url().includes('/api/'))calls.push(r.url());});page.on('dialog',dialog=>dialog.accept());
  await context.route('**/api/admin/dashboard-stats',r=>r.fulfill({json:{registeredCount:899,confirmedCount:669,reportCount:644,gradedCount:675}}));
  const auth={Authorization:`Bearer ${token}`};
  try{
    const before=await(await context.request.get(`${previewOrigin}/api/campaigns/${project.campaignId}`,{headers:auth})).json();
    await page.goto(`/#/campaigns/${legacy.campaignId}`);const cards=page.getByRole('region',{name:'Chức năng quản lý'});
    for(const name of ['Quản lý Đăng ký','Quản lý Sinh viên','Quản lý Giảng viên','Quản lý Doanh nghiệp','Phân công GVHD','Báo cáo thực tập','Bảng điểm thực tập','CSDL Thẩm định','Thông báo & Email','Cài đặt hệ thống','Kế hoạch triển khai','Quy định thực tập','Hướng dẫn GV','Cài đặt FAQ','Quản trị viên'])await expect(cards.getByRole('button',{name,exact:true})).toBeVisible();
    await expect(page.getByText('Số SV xác nhận',{exact:true})).toBeVisible();await page.screenshot({animations:'disabled',path:`${screenshots}/original-legacy-admin-desktop.png`,fullPage:true});
    await page.setViewportSize({width:390,height:844});await page.screenshot({animations:'disabled',path:`${screenshots}/original-legacy-admin-mobile.png`,fullPage:true});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.setViewportSize({width:1440,height:1000});
    await cards.getByRole('button',{name:'Kế hoạch triển khai',exact:true}).click();await expect(page.getByRole('heading',{name:'Cài đặt Kế hoạch'})).toBeVisible();await expect(page.getByText('Xem trước',{exact:true})).toBeVisible();
    const value='Kế hoạch kiểm tra riêng cho Thực tập, giữ giao diện soạn Word và Markdown';await page.locator('textarea').fill(value);await page.getByRole('button',{name:'Lưu kế hoạch',exact:true}).click();
    await expect.poll(async()=>{const r=await context.request.get(`${previewOrigin}/api/campaigns/${legacy.campaignId}`,{headers:auth});return(await r.json()).campaign.settings.plan;}).toBe(value);
    const after=await(await context.request.get(`${previewOrigin}/api/campaigns/${project.campaignId}`,{headers:auth})).json();expect(after.campaign.settings.plan).toBe(before.campaign.settings.plan);
    await feature(page,'faq-editor');await expect(page.getByRole('tab',{name:'FAQ Giảng viên',exact:true})).toBeVisible();await page.getByRole('tab',{name:'FAQ Giảng viên',exact:true}).click();await expect(page.locator('textarea')).toBeVisible();
    await feature(page,'guide-editor');await expect(page.getByRole('tab',{name:'Hướng dẫn Sinh viên',exact:true})).toBeVisible();await expect(page.getByRole('tab',{name:'Hướng dẫn Giảng viên',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Lưu hướng dẫn',exact:true})).toBeVisible();await expect(page.locator('input[type=file]')).toHaveCount(1);
    expect(calls.some(url=>/\/enrollments|\/submissions|chat-context/.test(url))).toBe(false);expect(errors).toEqual([]);
  }finally{await context.close();}
});

test('legacy lecturer PDF viewer preserves its cached PDF and rechecks access before reuse',async({browser})=>{
  const {page,context,classes,errors}=await session(browser,'lecturer');const c=classes.find(c=>c.legacy);let views=0,denied=false;const conditions:(string|undefined)[]=[];
  await context.route(/\/api\/lecturer\/students(?:\?.*)?$/,r=>r.fulfill({json:[{user_id:300,assignment_id:300,lecturer_id:1,advisor_role:'primary',student_id:'23029901',student_name:'Sinh viên PDF Thực tập',email:'23029901@vnu.edu.vn',course_code:'INT4002',report_status:'submitted',report_filename:'bao-cao-legacy.pdf',report_file_size:100}]}));
  await context.route('**/api/lecturer/grades/300',r=>r.fulfill({json:null}));
  await context.route('**/api/settings/campaign',r=>r.fulfill({json:{}}));
  await context.route('**/api/reports/final/300/view',r=>{views++;conditions.push(r.request().headers()['if-none-match']);if(denied)return r.fulfill({status:403,json:{error:'Quyền xem đã thay đổi'}});return r.request().headers()['if-none-match']==='"legacy-test"'?r.fulfill({status:304,headers:{ETag:'"legacy-test"'}}):r.fulfill({status:200,body:pdf(),contentType:'application/pdf',headers:{ETag:'"legacy-test"'}});});
  try{
    await page.goto(`/#/campaigns/${c.campaignId}?tab=students`);await page.getByRole('button',{name:'Xem & Chấm',exact:true}).click();await expect(page.locator('iframe')).toBeVisible();const old=await page.locator('iframe').getAttribute('src');await page.keyboard.press('Escape');
    await page.getByRole('button',{name:'Xem & Chấm',exact:true}).click();await expect(page.locator('iframe')).toBeVisible();expect(await page.locator('iframe').getAttribute('src')).toBe(old);expect(views).toBeGreaterThanOrEqual(2);expect(conditions.at(-1)).toBe('"legacy-test"');await page.keyboard.press('Escape');
    denied=true;await page.getByRole('button',{name:'Xem & Chấm',exact:true}).click();await expect(page.getByText('Quyền xem đã thay đổi',{exact:true})).toBeVisible();await expect(page.locator('iframe')).toHaveCount(0);expect(errors).toEqual([]);
  }finally{await context.close();}
});

test('returning to a visible question screen revalidates its content without loading records',async({browser})=>{
  const {page,context,classes,errors}=await session(browser,'student');const p=classes.find(c=>c.courseCode==='INT3132').campaignId;const statuses:number[]=[];let records=0;
  await page.clock.install();
  page.on('response',r=>{if(r.url().endsWith(`/campaigns/${p}/questions`))statuses.push(r.status());});page.on('request',r=>{if(r.url().includes('/enrollments'))records++;});
  try{
    await page.goto(`/#/campaigns/${p}?tab=questions`);await expect.poll(()=>statuses.length).toBe(1);expect(statuses[0]).toBe(200);
    await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));});expect(statuses).toEqual([200]);
    await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));});expect(statuses).toEqual([200]);
    await page.clock.fastForward(31_000);await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await expect.poll(()=>statuses.length).toBe(2);expect(statuses[1]).toBe(304);expect(records).toBe(0);expect(errors).toEqual([]);
  }finally{await context.close();}
});

test('compact chrome preserves all role navigation without loading records when menus open',async({browser})=>{
  for(const role of ['admin','lecturer','student'] as const){
    const {page,context,classes,errors}=await session(browser,role);const p=classes.find(c=>c.courseCode==='INT3132').campaignId;const calls:string[]=[];
    page.on('request',r=>{if(r.url().includes('/api/'))calls.push(r.url());});
    try{
      await page.goto(`/#/campaigns/${p}?tab=plan`);await expect(page.getByRole('heading',{name:'Kế hoạch',exact:true})).toBeVisible();
      const chrome=page.getByTestId('campaign-chrome');expect((await chrome.boundingBox())!.height).toBeLessThanOrEqual(88);
      await expect(chrome).not.toContainText('Đang hoạt động');await expect(chrome).not.toContainText('lần học');await expect(page.getByTestId('campaign-list-toolbar')).toHaveCount(0);
      await expect(page.getByRole('navigation',{name:'Chức năng nhóm môn'}).locator('[data-campaign-tab="plan"]')).toBeVisible();await expect(page.getByRole('button',{name:'Thêm chức năng'})).toHaveCount(0);
      const before=calls.length;await page.getByRole('button',{name:'Chọn học kỳ và nhóm môn'}).click();await expect(page.getByRole('dialog',{name:'Học kỳ và nhóm môn'}).getByLabel('Học kỳ',{exact:true})).toBeVisible();
      expect(calls.slice(before).filter(url=>url.includes('/api/campaigns/'))).toEqual([]);expect(calls.some(url=>/\/enrollments|\/submissions|chat-context/.test(url))).toBe(false);await page.keyboard.press('Escape');
      await feature(page,'students');await expect(page.getByRole('heading',{name:role==='student'?'Hồ sơ':'Danh sách sinh viên',exact:true})).toBeVisible();
      if(role!=='student')await expect(page.getByRole('columnheader',{name:'Sinh viên',exact:true})).toBeVisible();
      await page.screenshot({path:`${screenshots}/compact-${role}-desktop.png`,fullPage:true});
      await page.setViewportSize({width:390,height:844});const nav=page.getByRole('navigation',{name:'Chức năng nhóm môn'});
      await expect(nav.locator('[data-campaign-tab]')).toHaveCount(2);expect((await nav.boundingBox())!.height).toBe(36);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await feature(page,'plan');if(await nav.locator('[data-campaign-tab="plan"]').count())await expect(nav.locator('[data-campaign-tab="plan"]')).toHaveAttribute('aria-current','page');else await expect(nav.getByRole('button',{name:'Thêm chức năng'})).toHaveAttribute('aria-current','page');await expect(page.getByTestId('campaign-list-toolbar')).toHaveCount(0);
      await page.screenshot({path:`${screenshots}/compact-${role}-mobile.png`,fullPage:true});expect(errors).toEqual([]);
    }finally{await context.close();}
  }
});

test('filter drafts make no requests; apply is atomic, cancel discards, and clear retains search',async({browser})=>{
  const {page,context,classes,errors}=await session(browser,'admin');const c=classes.find(c=>c.courseCode==='INT3132');const calls:string[]=[];
  page.on('request',r=>{if(r.url().includes('/enrollments?'))calls.push(r.url());});
  const dialog=page.getByRole('dialog',{name:'Bộ lọc danh sách'}),button=page.getByRole('button',{name:/^Bộ lọc/});
  try{
    await page.goto(`/#/campaigns/${c.campaignId}?tab=students&q=24020001&page=2`);await expect(page.getByText('Không có sinh viên trong bộ lọc.',{exact:true})).toBeVisible();const before=calls.length;
    await button.click();await dialog.getByLabel('Học phần',{exact:true}).selectOption(c.courseCode);await dialog.getByLabel('Lớp học phần',{exact:true}).selectOption(c.id);await expect(dialog.getByLabel('Lớp học phần',{exact:true})).toHaveValue(c.id);expect(calls).toHaveLength(before);
    await dialog.getByRole('button',{name:'Hủy',exact:true}).click();await expect(button).toHaveAccessibleName('Bộ lọc');expect(page.url()).toContain('page=2');
    await button.click();await expect(dialog.getByLabel('Lớp học phần',{exact:true})).toHaveValue('');await dialog.getByLabel('Lớp học phần',{exact:true}).selectOption(c.id);await page.keyboard.press('Escape');await expect(button).toBeFocused();expect(calls).toHaveLength(before);
    await applyFilters(page,{'Học phần':c.courseCode,'Lớp học phần':c.id,'Trạng thái đề tài':'approved'});
    await expect(page.getByText('Sinh viên An',{exact:true})).toHaveCount(1);await expect(button).toHaveAccessibleName('Bộ lọc (3)');await expect.poll(()=>calls.length).toBe(before+1);expect(page.url()).not.toContain('page=');
    const applied=new URL(calls.at(-1)!);expect(applied.searchParams.get('courseCode')).toBe(c.courseCode);expect(applied.searchParams.get('classId')).toBe(c.id);expect(applied.searchParams.get('q')).toBe('24020001');
    const beforeClear=calls.length;await page.getByLabel('Tìm sinh viên',{exact:true}).fill('2402000');await expect(page).toHaveURL(new RegExp('classId='+c.id));await expect(page.getByLabel('Tìm sinh viên',{exact:true})).toHaveValue('2402000');
    await button.click();await dialog.getByRole('button',{name:'Xóa bộ lọc',exact:true}).click();await expect(button).toHaveAccessibleName('Bộ lọc');await expect(page.getByLabel('Tìm sinh viên',{exact:true})).toHaveValue('2402000');await expect(page).not.toHaveURL(/classId=/);await expect.poll(()=>calls.length).toBe(beforeClear+1);expect(new URL(calls.at(-1)!).searchParams.get('q')).toBe('2402000');
    await page.setViewportSize({width:320,height:740});await button.click();const box=(await dialog.boundingBox())!;expect(box.x).toBeGreaterThanOrEqual(0);expect(box.x+box.width).toBeLessThanOrEqual(320);expect(box.y+box.height).toBeGreaterThan(700);await expect(dialog).toHaveAttribute('aria-modal','true');
    await dialog.getByRole('button',{name:'Áp dụng',exact:true}).focus();await page.keyboard.press('Tab');await expect(dialog.getByRole('button',{name:'Đóng bộ lọc danh sách'})).toBeFocused();await page.keyboard.press('Escape');expect(errors).toEqual([]);
  }finally{await context.close();}
});

test('switching group clears filters while keeping an eligible teaching view',async({browser})=>{
  const {page,context,classes,errors}=await session(browser,'admin');const project=classes.find(c=>c.courseCode==='INT3132'),legacy=classes.find(c=>c.legacy);const calls:string[]=[];
  await context.route(/\/api\/lecturer\/students(?:\?.*)?$/,r=>r.fulfill({json:[]}));page.on('request',r=>{if(r.url().includes('/enrollments?'))calls.push(r.url());});
  try{
    await page.goto(`/#/campaigns/${project.campaignId}?tab=students&view=lecturer&q=Bình&courseCode=INT3132&topicStatus=approved`);await expect(page.getByRole('heading',{name:'Danh sách sinh viên',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Bộ lọc (2)',exact:true})).toBeVisible();await expect(page.getByText('Sinh viên Bình',{exact:true})).toHaveCount(1);const before=calls.length;
    await page.getByRole('button',{name:'Chọn học kỳ và nhóm môn'}).click();const dialog=page.getByRole('dialog',{name:'Học kỳ và nhóm môn'});await dialog.getByLabel('Học kỳ',{exact:true}).selectOption(legacy.semesterId);expect(calls).toHaveLength(before);await dialog.getByRole('button',{name:'Thực tập',exact:true}).click();
    await expect(page).toHaveURL(new RegExp(`/campaigns/${legacy.campaignId}\\?tab=students&view=lecturer$`));await expect(page.getByRole('button',{name:'Bộ lọc',exact:true})).toBeVisible();await expect(page.getByLabel('Tìm sinh viên',{exact:true})).toHaveValue('');await expect(page.getByRole('dialog')).toHaveCount(0);expect(errors).toEqual([]);
  }finally{await context.close();}
});

test('legacy reports share one title and toolbar, preserve adviser filters and URL pagination',async({browser})=>{
  const {page,context,classes,errors}=await session(browser,'admin');const c=classes.find(c=>c.legacy);const requests:URL[]=[];
  await context.route(/\/api\/admin\/reports\/final(?:\?.*)?$/,r=>{
    const q=new URL(r.request().url()).searchParams;requests.push(new URL(r.request().url()));const page=Number(q.get('page')||1),limit=Number(q.get('limit')||25);
    return r.fulfill({json:{items:Array.from({length:25},(_,i)=>({user_id:500+i,student_id:String(23025000+i),student_name:`Sinh viên lọc ${i}`,course_code:'INT4002',report_status:'missing',primary_advisors:'TS. Alpha'})),total:75,studentCount:75,page,limit,totalPages:3,summary:{report_missing:75,advisorOptions:JSON.stringify(['TS. Alpha','TS. Beta'])}}});
  });
  try{
    await page.goto(`/#/campaigns/${c.campaignId}?tab=reports&page=2`);await expect(page.locator('tbody tr')).toHaveCount(25);expect(page.url()).toContain('page=2');expect(requests).toHaveLength(1);expect(requests[0].searchParams.get('page')).toBe('2');
    await expect(page.locator('main h1')).toHaveCount(1);await expect(page.getByRole('button',{name:/^Xuất XLSX/})).toHaveCount(1);await expect(page.locator('main input:not([type=checkbox])')).toHaveCount(1);
    await applyFilters(page,{'Học phần':'INT4002','GVHD chính':'TS. Alpha','Trạng thái báo cáo':'missing'});await expect(page.getByRole('button',{name:'Bộ lọc (3)',exact:true})).toBeVisible();await expect.poll(()=>requests.length).toBe(2);
    expect(requests[1].searchParams.get('advisor')).toBe('TS. Alpha');expect(requests[1].searchParams.get('status')).toBe('missing');expect(requests[1].searchParams.get('courseCode')).toBe('INT4002');expect(requests[1].searchParams.get('page')).toBe('1');
    await page.screenshot({path:`${screenshots}/compact-legacy-reports.png`,fullPage:true});expect(errors).toEqual([]);
  }finally{await context.close();}
});

test('project table retains invalid drafts, saves valid rows, blocks navigation and never opens a generic profile',async({browser})=>{
 const {page,context,classes,token,errors}=await session(browser,'admin'),c=classes.find(c=>c.courseCode==='INT3132');const calls:string[]=[];page.on('request',r=>{if(r.method()==='PATCH'&&r.url().includes('/bulk'))calls.push(r.url());});
 try{
  await page.goto(`/#/campaigns/${c.campaignId}?tab=students&classId=${c.id}`);const rowB=page.getByRole('row').filter({hasText:'24020002'}),rowC=page.getByRole('row').filter({hasText:'24020003'});
  for(const [row,id,title,reason]of [[rowB,'24020002','Đề tài B lưu hàng loạt','Khoa điều chỉnh'],[rowC,'24020003','Đề tài C chưa có lý do','']] as const){await row.getByRole('button',{name:'Sửa đề tài',exact:true}).click();await row.getByRole('textbox',{name:'Đề tài '+id,exact:true}).fill(title);if(reason)await row.getByRole('textbox',{name:'Lý do đề tài '+id,exact:true}).fill(reason);}
  expect(calls).toHaveLength(0);await expect(page.getByRole('button',{name:'Lưu thay đổi (2)',exact:true})).toBeVisible();
  const inlineRequest=page.waitForRequest(r=>r.method()==='PATCH'&&r.url().includes('/enrollments/bulk'));
  await rowB.getByRole('button',{name:'Lưu',exact:true}).click();const submitted=(await inlineRequest).postDataJSON().rows;expect(submitted).toHaveLength(1);expect(submitted[0].topic.title).toBe('Đề tài B lưu hàng loạt');
  await expect(page.getByRole('button',{name:'Lưu thay đổi (1)',exact:true})).toBeVisible();await expect(rowB.getByRole('button',{name:'Lưu',exact:true})).toBeDisabled();await expect(rowC.getByRole('textbox',{name:'Đề tài 24020003',exact:true})).toHaveValue('Đề tài C chưa có lý do');
  // Re-edit the saved row for the partial bulk case, without altering the
  // submission and topic used by the later grading acceptance case.
  await rowB.getByRole('textbox',{name:'Đề tài 24020002',exact:true}).fill('Đề tài B tiếp tục điều chỉnh');await rowB.getByRole('textbox',{name:'Lý do đề tài 24020002',exact:true}).fill('Khoa điều chỉnh tiếp');
  expect(calls).toHaveLength(1);await expect(page.getByRole('button',{name:'Lưu thay đổi (2)',exact:true})).toBeVisible();await page.getByRole('button',{name:'Lưu thay đổi (2)',exact:true}).click();await expect(page.getByText('Đã lưu 1 sinh viên; 1 dòng cần xử lý.',{exact:true})).toBeVisible();expect(calls).toHaveLength(2);await expect(page.getByRole('button',{name:'Lưu thay đổi (1)',exact:true})).toBeVisible();await expect(rowC.getByRole('alert')).toBeVisible();
  await page.getByRole('navigation',{name:'Chức năng nhóm môn'}).locator('[data-campaign-tab="plan"]').click();const guard=page.getByRole('dialog',{name:'Thay đổi chưa lưu'});await expect(guard).toBeVisible();await guard.getByRole('button',{name:'Ở lại',exact:true}).click();expect(page.url()).toContain('tab=students');await expect(rowC.getByRole('textbox',{name:'Đề tài 24020003',exact:true})).toHaveValue('Đề tài C chưa có lý do');
  await page.getByRole('navigation',{name:'Chức năng nhóm môn'}).locator('[data-campaign-tab="plan"]').click();await guard.getByRole('button',{name:'Bỏ thay đổi',exact:true}).click();await expect(page).toHaveURL(/tab=plan/);await feature(page,'students');
  await expect(page.getByRole('button',{name:/^(Mở|Xem) hồ sơ$/})).toHaveCount(0);await expect(page.getByTestId('campaign-chrome').getByRole('heading')).toHaveText('Danh sách sinh viên');await page.screenshot({path:`${screenshots}/project-unified-admin-desktop.png`,fullPage:true});await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:`${screenshots}/project-unified-admin-mobile.png`,fullPage:true});expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('Khoa previews and deletes exactly one project enrollment while its sibling course remains',async({browser})=>{
 const {page,context,classes,token,errors}=await session(browser,'admin'),c=classes.find(c=>c.courseCode==='INT3132');const headers={Authorization:`Bearer ${token}`};
 try{
  const before=await(await context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}/enrollments`,{headers})).json();const target=before.items.find(e=>e.studentId==='24020003'&&e.classId===c.id),sibling=before.items.find(e=>e.studentId==='24020003'&&e.id!==target.id);expect(sibling).toBeTruthy();
  await page.goto(`/#/campaigns/${c.campaignId}?tab=students&classId=${c.id}`);await page.getByRole('checkbox',{name:`Chọn 24020003 ${c.code}`,exact:true}).check();await page.getByRole('button',{name:'Xóa khỏi danh sách (1)',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Xóa khỏi danh sách'});await expect(dialog).toContainText('24020003');
  await dialog.getByRole('button',{name:'Hủy',exact:true}).click();expect((await(await context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}/enrollments`,{headers})).json()).total).toBe(before.total);
  await page.getByRole('button',{name:'Xóa khỏi danh sách (1)',exact:true}).click();await dialog.getByRole('textbox',{name:'Lý do xóa',exact:true}).fill('Xóa đúng học phần cần bỏ');await dialog.getByRole('button',{name:'Xác nhận xóa vĩnh viễn',exact:true}).click();await expect(page.getByText('Đã xóa hoàn tất dữ liệu và tệp của lần học.',{exact:true})).toBeVisible();
  const after=await(await context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}/enrollments`,{headers})).json();expect(after.total).toBe(before.total-1);expect(after.items.some(e=>e.id===target.id)).toBe(false);expect(after.items.find(e=>e.id===sibling.id)).toEqual(sibling);expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('project drafts block browser back and can save before changing the applied filter',async({browser})=>{
 const {page,context,classes,errors}=await session(browser,'admin'),c=classes.find(c=>c.courseCode==='INT3132');
 try{
  await page.goto('/#/classes');await page.getByRole('link',{name:/Mở quản lý Thực hành nghiên cứu/}).click();await feature(page,'students');await applyFilters(page,{'Lớp học phần':c.id});
  const row=page.getByRole('row').filter({hasText:'24020002'});await expect(row).toHaveCount(1);await row.getByRole('button',{name:'Sửa đề tài',exact:true}).click();await row.getByRole('textbox',{name:'Đề tài 24020002',exact:true}).fill('Đề tài lưu khi chuyển bộ lọc');await row.getByRole('textbox',{name:'Lý do đề tài 24020002',exact:true}).fill('Đối soát Khoa');
  await page.goBack();const guard=page.getByRole('dialog',{name:'Thay đổi chưa lưu'});await expect(guard).toBeVisible();await guard.getByRole('button',{name:'Ở lại',exact:true}).click();await expect(page).toHaveURL(/tab=students/);await expect(row.getByRole('textbox',{name:'Đề tài 24020002',exact:true})).toHaveValue('Đề tài lưu khi chuyển bộ lọc');
  await page.getByRole('button',{name:/^Bộ lọc/}).click();const filters=page.getByRole('dialog',{name:'Bộ lọc danh sách',exact:true});await filters.getByLabel('Trạng thái đề tài',{exact:true}).selectOption('pending');await filters.getByRole('button',{name:'Áp dụng',exact:true}).click();await expect(guard).toBeVisible();await guard.getByRole('button',{name:'Lưu và tiếp tục',exact:true}).click();await expect(page).toHaveURL(/topicStatus=pending/);await expect(page.getByRole('button',{name:'Lưu thay đổi (0)',exact:true})).toBeVisible();await expect(page.getByText('Đề tài lưu khi chuyển bộ lọc',{exact:true})).toBeVisible();expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('project overview explains enrollment counts and import preview skips rows without STT',async({browser})=>{
 const {page,context,classes,errors}=await session(browser,'admin'),c=classes.find(c=>c.courseCode==='INT3132');
 try{
  await page.goto(`/#/campaigns/${c.campaignId}`);await expect(page.getByText('Số lần học',{exact:true})).toBeVisible();await expect(page.getByText('101%',{exact:true})).toHaveCount(0);await expect(page.getByText('200%',{exact:true})).toHaveCount(0);
  await feature(page,'students');await page.getByRole('button',{name:'Import danh sách',exact:true}).click();
  const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['STT','Mã SV','Họ và tên','Lớp khóa học','Mã LMH'],[1,'24029998','Có số thứ tự','CS1','INT3132 1'],['','24029999','Không có số thứ tự','CS1','INT3132 1']]),'DACN');
  await page.locator('input[type=file]').setInputFiles({name:'roster.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:XLSX.write(book,{type:'buffer',bookType:'xlsx'})});await page.getByRole('button',{name:'Xem trước',exact:true}).click();await expect(page.getByText('1 sinh viên/lớp',{exact:true})).toBeVisible();await expect(page.getByText('1 dòng bỏ qua vì thiếu STT',{exact:true})).toBeVisible();await page.getByRole('checkbox',{name:'Chỉ hiện dòng cần xử lý',exact:true}).uncheck();await expect(page.getByText('Có số thứ tự',{exact:true})).toBeVisible();await expect(page.getByText('Không có số thứ tự',{exact:true})).toHaveCount(0);expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('old project links use the unified list for Khoa and lecturers without membership or profile controls',async({browser})=>{
 for(const role of ['admin','lecturer'] as const){
  const {page,context,classes,token,errors}=await session(browser,role),c=classes.find(c=>c.courseCode==='INT3132');
  const list=await(await context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}/enrollments?projection=student-list`,{headers:{Authorization:`Bearer ${token}`}})).json();
  const enrollment=list.items.find(e=>e.classId===c.id);expect(enrollment).toBeTruthy();
  const detailRequests:string[]=[];page.on('request',r=>{if(r.method()==='GET'&&new URL(r.url()).pathname.startsWith('/api/enrollments/'))detailRequests.push(r.url());});
  try{
   for(const tab of ['students','assignments','reports']){
    await page.goto(`/#/campaigns/${c.campaignId}?tab=${tab}&enrollmentId=${enrollment.id}`);
    await expect(page).toHaveURL(/tab=students/);await expect(page.getByTestId('campaign-chrome').getByRole('heading')).toHaveText('Danh sách sinh viên');
    await expect(page.locator('#project-row-'+enrollment.id)).toBeVisible();
    for(const name of ['Tư cách','Thao tác'])await expect(page.getByRole('columnheader',{name,exact:true})).toHaveCount(0);
    await expect(page.getByRole('button',{name:/^(Mở|Xem) hồ sơ$/})).toHaveCount(0);
    await expect(page.getByRole('dialog',{name:'Hồ sơ sinh viên',exact:true})).toHaveCount(0);
   }
   expect(detailRequests).toEqual([]);await page.goto(`/#/campaigns/${c.campaignId}?tab=students&panel=grades&enrollmentId=${enrollment.id}`);await expect(page.locator('main h1')).toHaveText('Bảng điểm');await expect(page.getByRole('region',{name:'Đánh giá',exact:true})).toBeVisible();expect(detailRequests.length).toBeGreaterThan(0);expect(errors).toEqual([]);
  }finally{await context.close();}
 }
});

test('Khoa adds a new student and a second course without overwriting the shared account; duplicate class is blocked',async({browser})=>{
 const {page,context,classes,errors,token}=await session(browser,'admin'),a=classes.find(c=>c.courseCode==='INT3132'),b=classes.find(c=>c.courseCode==='INT3131');
 const lookups:string[]=[];page.on('request',r=>{if(r.url().includes('/student-lookup'))lookups.push(r.url());});
 try{
  await page.goto(`/#/campaigns/${a.campaignId}?tab=students&classId=${a.id}`);await page.getByRole('button',{name:'Thêm sinh viên',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Thêm sinh viên vào lớp'});
  await dialog.getByRole('textbox',{name:'MSSV',exact:true}).fill('249999');await page.waitForTimeout(350);expect(lookups).toEqual([]);
  await dialog.getByRole('textbox',{name:'MSSV',exact:true}).fill('24999901');await expect(dialog.getByRole('textbox',{name:'Họ tên',exact:true})).toBeVisible();expect(lookups).toHaveLength(1);
  await dialog.getByRole('textbox',{name:'Họ tên',exact:true}).fill('Sinh viên thêm thủ công');await dialog.getByLabel('Ngày sinh',{exact:true}).fill('2006-02-03');await dialog.getByLabel('Lớp khóa học',{exact:true}).fill('CS1');
  await dialog.getByRole('button',{name:'Thêm sinh viên',exact:true}).click();await expect(page.getByText('Đã thêm sinh viên vào lớp.',{exact:true})).toBeVisible();await expect(page.getByText('Sinh viên thêm thủ công',{exact:true})).toHaveCount(1);
  await page.getByRole('button',{name:'Thêm sinh viên',exact:true}).click();await dialog.getByRole('textbox',{name:'MSSV',exact:true}).fill('24999901');await expect(dialog.getByText('Sinh viên đã có trong lớp này.',{exact:false})).toBeVisible();await expect(dialog.getByRole('button',{name:'Thêm sinh viên',exact:true})).toBeDisabled();await expect(dialog.getByRole('textbox',{name:'Họ tên',exact:true})).toHaveAttribute('readonly','');
  await dialog.getByLabel('Lớp học phần thêm sinh viên',{exact:true}).selectOption(b.id);await dialog.getByRole('button',{name:'Thêm sinh viên',exact:true}).click();await expect(dialog).toHaveCount(0);
  await applyFilters(page,{'Lớp học phần':''});await page.getByLabel('Tìm sinh viên',{exact:true}).fill('24999901');await expect(page.getByText('Sinh viên thêm thủ công',{exact:true})).toHaveCount(2);
  const headers={Authorization:'Bearer '+token};const added=await(await context.request.get(`${previewOrigin}/api/campaigns/${a.campaignId}/enrollments?q=24999901`,{headers})).json();const target=added.items.find(e=>e.classId===a.id);expect((await context.request.put(`${previewOrigin}/api/admin/enrollments/${target.id}/assignments`,{headers,data:{expectedRevision:target.revision,assignments:[{lecturerId:1,role:'primary'}]}})).status()).toBe(200);await page.screenshot({path:`${screenshots}/project-add-student-desktop.png`,fullPage:true});expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('grading workbench preserves drafts on navigation, saves one record and shows PDF beside the form',async({browser})=>{
 const {page,context,classes,errors,token}=await session(browser,'lecturer'),c=classes.find(c=>c.courseCode==='INT3132');
 const calls:{method:string;url:string}[]=[];page.on('request',r=>{if(r.url().includes('/api/'))calls.push({method:r.method(),url:r.url()});});
 try{
  const sv=await(await context.request.get(`${previewOrigin}/__academic_preview/session?role=student`)).json(),svHeaders={Authorization:'Bearer '+sv.token};
  const own=await(await context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}/enrollments`,{headers:svHeaders})).json();
  let report=own.items.find(e=>e.classId===c.id);
  if (report.lockedAt || report.submissionLockedAt || report.topicReview?.status !== 'approved') {
    const adminSession=await(await context.request.get(`${previewOrigin}/__academic_preview/session?role=admin`)).json(),adminHeaders={Authorization:'Bearer '+adminSession.token};
    if (report.lockedAt) {
      const unlocked=await context.request.put(`${previewOrigin}/api/admin/enrollments/${report.id}/grade-lock`,{headers:adminHeaders,data:{expectedRevision:report.revision,locked:false,reason:'Chuẩn bị fixture kiểm thử'}});
      if (unlocked.status()===200) report=await unlocked.json();
    }
    if (report.topicReview?.status!=='approved') {
      const appr=await context.request.put(`${previewOrigin}/api/admin/enrollments/${report.id}/topic`,{headers:adminHeaders,data:{expectedRevision:report.revision,title:report.topic||'Xây dựng hệ thống học máy',reason:'Chuẩn bị fixture kiểm thử'}});
      if (appr.status()===200) report=await appr.json();
    }
  }
  const v=report.versions.at(-1);
  const submitted=await context.request.post(`${previewOrigin}/api/enrollments/${report.id}/submission`,{headers:svHeaders,multipart:{expectedRevision:String(report.revision),reusePdfVersionId:v.id,slidesUrl:v.slidesUrl,demoUrl:v.demoUrl}});expect(submitted.status()).toBe(200);
  await page.goto(`/#/campaigns/${c.campaignId}?tab=students`);await expect(page.getByRole('columnheader',{name:'Đề tài',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Thêm sinh viên',exact:true})).toHaveCount(0);expect(calls.some(r=>/\/submissions\/.*\/view/.test(r.url))).toBe(false);
  await feature(page,'grades');await expect(page.getByRole('columnheader',{name:'Điểm GVHD',exact:true})).toBeVisible();expect(calls.some(r=>/\/submissions\/.*\/view/.test(r.url))).toBe(false);
  await page.getByRole('row').filter({hasText:'24020001'}).filter({hasText:'INT3132'}).getByRole('button',{name:'Sinh viên An',exact:true}).click();
  await expect(page.locator('iframe[title^="Báo cáo"]')).toBeVisible();await expect(page.getByRole('spinbutton',{name:'Điểm GVHD',exact:true})).toBeVisible();await page.getByRole('spinbutton',{name:'Điểm GVHD',exact:true}).fill('8.1');await page.getByRole('textbox',{name:'Nhận xét chấm điểm',exact:true}).fill('Nháp không được tự lưu');expect(calls.some(r=>r.method==='PUT'&&r.url.includes('/project-evaluations/'))).toBe(false);
  await page.getByRole('button',{name:'Sinh viên tiếp',exact:true}).click();const guard=page.getByRole('dialog',{name:'Thay đổi chưa lưu'});await expect(guard).toBeVisible();await guard.getByRole('button',{name:'Ở lại',exact:true}).click();await expect(page.getByRole('spinbutton',{name:'Điểm GVHD',exact:true})).toHaveValue('8.1');
  await page.getByRole('button',{name:'Lưu & tiếp theo',exact:true}).click();await expect(page.getByRole('heading',{level:2})).not.toHaveText('Sinh viên An');await expect(page.getByRole('spinbutton')).toBeVisible();expect(calls.filter(r=>r.method==='PUT'&&r.url.includes('/project-evaluations/'))).toHaveLength(1);
  await page.getByRole('textbox',{name:'Nhận xét chấm điểm',exact:true}).fill('Bỏ nháp khi chuyển chức năng');await page.getByRole('navigation',{name:'Chức năng nhóm môn'}).locator('[data-campaign-tab="students"]').click();await expect(guard).toBeVisible();await guard.getByRole('button',{name:'Bỏ thay đổi',exact:true}).click();await expect(page.getByTestId('campaign-chrome').getByRole('heading')).toHaveText('Danh sách sinh viên');
  await feature(page,'grades');await page.getByRole('row').filter({hasText:'24020001'}).filter({hasText:'INT3132'}).getByRole('button',{name:'Sinh viên An',exact:true}).click();await expect(page.getByRole('spinbutton',{name:'Điểm GVHD',exact:true})).toHaveValue('8.1');
  await page.screenshot({path:`${screenshots}/project-grading-desktop.png`,fullPage:true});await page.setViewportSize({width:390,height:844});await expect(page.getByRole('tab',{name:'Đánh giá',exact:true})).toHaveAttribute('aria-selected','true');await page.getByRole('tab',{name:'Báo cáo',exact:true}).click();await expect(page.locator('iframe[title^="Báo cáo"]')).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.screenshot({path:`${screenshots}/project-grading-mobile.png`,fullPage:true});expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('concurrent grading rejects a stale draft and old PDF versions remain read-only',async({browser})=>{
 const {page,context,classes,token,errors}=await session(browser,'lecturer'),c=classes.find(c=>c.courseCode==='INT3132'),headers={Authorization:'Bearer '+token};
 try{
  // This case also runs alone: prepare a valid local submission instead of
  // relying on reports or grade locks left by earlier UI tests.
  const rows=await(await context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}/enrollments?classId=${c.id}`,{headers})).json();let ready=rows.items.find(e=>e.studentId==='24020001');
  const adminSession=await(await context.request.get(`${previewOrigin}/__academic_preview/session?role=admin`)).json(),adminHeaders={Authorization:'Bearer '+adminSession.token};
  if(ready.lockedAt){const unlocked=await context.request.put(`${previewOrigin}/api/admin/enrollments/${ready.id}/grade-lock`,{headers:adminHeaders,data:{expectedRevision:ready.revision,locked:false,reason:'Chuẩn bị fixture kiểm thử'}});expect(unlocked.status()).toBe(200);ready=await unlocked.json();}
  const reopened=await context.request.post(`${previewOrigin}/api/admin/enrollments/${ready.id}/submission/reopen`,{headers:adminHeaders,data:{expectedRevision:ready.revision,submissionUntil:'2099-01-01T00:00:00Z',reason:'Chuẩn bị fixture kiểm thử'}});expect(reopened.status()).toBe(200);ready=await reopened.json();
  if(ready.topicReview.status!=='approved'){const approved=await context.request.put(`${previewOrigin}/api/enrollments/${ready.id}/topic`,{headers,data:{expectedRevision:ready.revision,title:'Đề tài kiểm thử xung đột'}});expect(approved.status()).toBe(200);ready=await approved.json();}
  const sv=await(await context.request.get(`${previewOrigin}/__academic_preview/session?role=student`)).json();const submitted=await context.request.post(`${previewOrigin}/api/enrollments/${ready.id}/submission`,{headers:{Authorization:'Bearer '+sv.token},multipart:{expectedRevision:String(ready.revision),slidesUrl:'https://drive.google.com/file/d/slides/view',demoUrl:'https://drive.google.com/file/d/video/view',pdf:{name:'fixture.pdf',mimeType:'application/pdf',buffer:pdf()}}});expect(submitted.status()).toBe(200);
  await page.goto(`/#/campaigns/${c.campaignId}?tab=grades&classId=${c.id}`);await page.getByRole('row').filter({hasText:'24020001'}).getByRole('button',{name:'Sinh viên An',exact:true}).click();await page.getByRole('spinbutton',{name:'Điểm GVHD',exact:true}).fill('8.7');await page.getByRole('textbox',{name:'Nhận xét chấm điểm',exact:true}).fill('Bản nháp sẽ xung đột');
  const id=new URLSearchParams(page.url().split('?')[1]).get('enrollmentId')!;const e=await(await context.request.get(`${previewOrigin}/api/enrollments/${id}`,{headers})).json();
  const updated=await context.request.put(`${previewOrigin}/api/enrollments/${id}/project-evaluations/advisor`,{headers,data:{score:8.3,comment:'Phiên làm việc khác',submissionVersionId:e.versions.at(-1).id,expectedRevision:e.revision}});expect(updated.status()).toBe(200);
  await page.getByRole('button',{name:'Lưu điểm',exact:true}).click();await expect(page.getByRole('alert').filter({hasText:'Hồ sơ đã thay đổi'})).toBeVisible();await expect(page.getByRole('spinbutton',{name:'Điểm GVHD',exact:true})).toHaveValue('8.7');
  await page.getByRole('button',{name:'Tải lại hồ sơ',exact:true}).click();await page.getByRole('dialog',{name:'Thay đổi chưa lưu'}).getByRole('button',{name:'Bỏ thay đổi',exact:true}).click();await expect(page.getByRole('spinbutton',{name:'Điểm GVHD',exact:true})).toHaveValue('8.3');
  await page.getByRole('combobox',{name:'Phiên bản báo cáo',exact:true}).selectOption(e.versions[0].id);await expect(page.getByText('Đang xem bản cũ',{exact:false})).toBeVisible();await expect(page.getByRole('button',{name:'Lưu điểm',exact:true})).toBeDisabled();await expect(page.getByRole('spinbutton',{name:'Điểm GVHD',exact:true})).toHaveValue(String(e.evaluations?.[e.versions[0].id]?.advisor?.score??''));expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('database outage shows a service alert and a connection retry instead of a session expiry dialog',async({browser})=>{
 const context=await browser.newContext();let checks=0,available=false;
 await context.route('**/*',route=>{const url=new URL(route.request().url());return['127.0.0.1','localhost'].includes(url.hostname)?route.continue():route.abort();});
 await context.route('**/api/ready',route=>{checks++;return route.fulfill({status:available?200:503,json:!available?{database:'quota_blocked',code:'DB_QUOTA_EXCEEDED',retryAt:'2026-10-31T00:00:00.000Z'}:{status:'ready'}});});
 const page=await context.newPage();
 try{await page.goto('/#/classes');await expect(page.getByRole('alert')).toContainText('hết hạn mức');await expect(page.getByRole('alert')).toContainText('31/10/2026');await expect(page.getByRole('heading',{name:'Thông Báo Phiên Làm Việc',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Đăng nhập lại',exact:true})).toHaveCount(0);
  const before=checks;available=true;await page.getByRole('button',{name:'Kiểm tra lại kết nối',exact:true}).click();await expect(page.getByRole('alert')).toHaveCount(0);expect(checks).toBe(before+1);
 }finally{await context.close();}
});

test('a database 503 keeps an authenticated account and token in the browser',async({browser})=>{
 const {page,context,token}=await session(browser,'admin');
 await context.route(/\/api\/me\/campaigns(?:\?.*)?$/,route=>route.fulfill({status:503,json:{error:'Cơ sở dữ liệu đã hết hạn mức truy vấn.',code:'DB_QUOTA_EXCEEDED'}}));
 try{await page.goto('/#/classes');await expect(page.getByText('Cơ sở dữ liệu đã hết hạn mức truy vấn.',{exact:true})).toBeVisible();expect(await page.evaluate(()=>localStorage.getItem('token'))).toBe(token);await expect(page.getByRole('heading',{name:'Đăng nhập',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Đăng nhập lại',exact:true})).toHaveCount(0);}finally{await context.close();}
});

test('a legacy backend 401 during database downtime keeps the session and coalesces outage checks',async({browser})=>{
 const {page,context,token}=await session(browser,'admin');let checks=0;
 await context.route('**/api/ready',route=>{checks++;return route.fulfill({status:503,json:{database:'unavailable'}});});
 try{await page.goto('/#/classes');await expect(page.getByRole('heading',{name:'Trang chủ',exact:true})).toBeVisible();await page.evaluate(()=>{window.dispatchEvent(new Event('auth-expired'));window.dispatchEvent(new Event('auth-expired'));});await expect(page.getByRole('alert')).toContainText('tạm thời không truy cập');expect(checks).toBe(1);expect(await page.evaluate(()=>localStorage.getItem('token'))).toBe(token);await expect(page.getByRole('heading',{name:'Đăng nhập',exact:true})).toHaveCount(0);}finally{await context.close();}
});

test('a real invalid session is cleared when the database is ready',async({browser})=>{
 const {page,context}=await session(browser,'admin');
 await context.route('**/api/ready',route=>route.fulfill({json:{status:'ready'}}));
 try{await page.goto('/#/classes');await expect(page.getByRole('heading',{name:'Trang chủ',exact:true})).toBeVisible();await page.evaluate(()=>window.dispatchEvent(new Event('auth-expired')));await expect(page.getByRole('heading',{name:'Không thể đăng nhập',exact:true})).toBeVisible();expect(await page.evaluate(()=>localStorage.getItem('token'))).toBeNull();}finally{await context.close();}
});

test('project search, filters and guide navigation keep project wording for Khoa and lecturers on desktop and mobile',async({browser})=>{
 for(const role of ['admin','lecturer']as const){
  const {page,context,classes,errors}=await session(browser,role),campaign=classes.find(c=>c.courseCode==='INT3132').campaignId;
  try{
   await page.goto(`/#/campaigns/${campaign}?tab=students`);
   await expect(page.getByRole('heading',{name:'Danh sách sinh viên',exact:true})).toBeVisible();
   await expect(page.getByLabel('Tìm sinh viên',{exact:true})).toHaveAttribute('placeholder','Tìm MSSV, họ tên, đề tài, giảng viên…');await page.screenshot({path:`${screenshots}/business-${role}-desktop.png`,fullPage:true});
   await page.getByRole('button',{name:/^Bộ lọc/}).click();const filters=page.getByRole('dialog',{name:'Bộ lọc danh sách'});await expect(filters.getByRole('option',{name:'Đã rút',exact:true})).toHaveCount(0);await filters.getByRole('button',{name:'Hủy',exact:true}).click();
   await page.setViewportSize({width:390,height:844});await expect(page.getByLabel('Tìm sinh viên',{exact:true})).toHaveAttribute('placeholder','Tìm MSSV, họ tên, đề tài, giảng viên…');
   await page.screenshot({path:`${screenshots}/business-${role}-mobile.png`,fullPage:true});await page.goto('/#/lecturer-guide');await expect(page).toHaveURL(/tab=guide/);await expect(page.getByRole('heading',{name:'Hướng dẫn sử dụng',exact:true})).toBeVisible();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);expect(errors).toEqual([]);
  }finally{await context.close();}
 }
});

test('project-only personal profile has no internship selector or legacy settings request and accepts optional academic details',async({browser})=>{
 const {page,context,errors}=await session(browser,'student');const legacyRequests:string[]=[];
 page.on('request',r=>{if(new URL(r.url()).pathname==='/api/settings/campaign')legacyRequests.push(r.method());});
 try{
  await page.goto('/#/profile');await expect(page.getByRole('heading',{name:/Cập nhật Hồ sơ cá nhân/})).toBeVisible();
  await expect(page.getByLabel('Học phần Thực tập (hồ sơ cũ)',{exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Ngày sinh',{exact:true})).not.toHaveAttribute('required');await page.getByLabel('Ngày sinh',{exact:true}).fill('');
  await expect(page.getByLabel('Lớp khóa học',{exact:true})).not.toHaveAttribute('required');await page.getByLabel('Lớp khóa học',{exact:true}).fill('');
  await page.locator('input[type=tel]').fill('0912345678');page.on('dialog',d=>d.accept());await page.getByRole('button',{name:'Lưu Hồ sơ',exact:true}).click();await expect(page).toHaveURL(/\/#\/$/);
  expect(legacyRequests).toEqual([]);expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('legacy personal profile retains its internship course and class controls',async({browser})=>{
 const {page,context,errors}=await session(browser,'legacy-student');
 try{
  await page.goto('/#/profile');const course=page.getByLabel('Học phần Thực tập (hồ sơ cũ)',{exact:true});await expect(course).toBeVisible();await expect(course).toHaveValue('Thực tập Doanh nghiệp INT4002');await expect(course.getByRole('option')).toHaveCount(4);await expect(page.getByLabel('Lớp khóa học',{exact:true})).toHaveAttribute('required');expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('lecturer profile changes the display name while preserving the official qualification',async({browser})=>{
 const {page,context,errors}=await session(browser,'lecturer');
 try{
  await page.goto('/#/profile');await page.locator('input[type=text]:not([disabled])').fill('Alpha chỉnh tên');page.on('dialog',d=>d.accept());await page.getByRole('button',{name:'Lưu Hồ sơ',exact:true}).click();await expect(page).toHaveURL(/\/#\/$/);
  const session=await(await context.request.get(`${previewOrigin}/__academic_preview/session?role=lecturer`)).json();expect(session.user.name).toBe('TS. Alpha chỉnh tên');expect(session.user.role).toBe('lecturer');expect(errors).toEqual([]);
 }finally{await context.close();}
});

test('settings only edit operational fields; dedicated content editors occur once and saving preserves second-level deadlines',async({browser})=>{
 const {page,context,classes,token,errors}=await session(browser,'admin'),campaign=classes.find(c=>c.courseCode==='INT3132').campaignId,headers={Authorization:'Bearer '+token};
 try{
  let meta=await(await context.request.get(`${previewOrigin}/api/campaigns/${campaign}`,{headers})).json();
  const until='2099-12-20T16:59:59.000Z';const changed=await context.request.put(`${previewOrigin}/api/admin/campaigns/${campaign}/settings`,{headers,data:{expectedRevision:meta.campaign.revision,settings:{topicCloseAt:until}}});expect(changed.status()).toBe(200);
  meta=await(await context.request.get(`${previewOrigin}/api/campaigns/${campaign}`,{headers})).json();
  const saved:any[]=[];page.on('request',r=>{if(r.method()==='PUT'&&r.url().endsWith(`/campaigns/${campaign}/settings`))saved.push(r.postDataJSON());});
  await page.goto(`/#/campaigns/${campaign}?tab=settings`);await expect(page.getByRole('heading',{name:'Thiết lập',exact:true})).toBeVisible();await expect(page.locator('textarea')).toHaveCount(0);await expect(page.locator('input[type=file]')).toHaveCount(0);await expect(page.locator('input[type=datetime-local]')).toHaveCount(6);
  await expect(page.getByLabel('Khai đề tài — Đóng lúc',{exact:true})).toHaveValue('2099-12-20T23:59:59');
  await page.getByRole('button',{name:'Lưu thiết lập nhóm môn',exact:true}).click();await expect.poll(()=>saved.length).toBe(1);expect(saved[0].settings.topicCloseAt).toBe(until);expect(Object.keys(saved[0].settings).sort()).toEqual(['topicOpenAt','topicCloseAt','submissionOpenAt','submissionCloseAt','gradingOpenAt','gradingCloseAt','allowSubmitWithoutTopicApproval','notifyOnCompletion','publishGradesToStudents'].sort());
  await page.getByLabel('Khai đề tài — Đóng lúc',{exact:true}).fill('2099-12-22T23:59:59');
  await page.getByLabel('Nộp bài — Mở lúc',{exact:true}).fill('2099-12-14T08:30');
  await page.getByRole('button',{name:'Lưu thiết lập nhóm môn',exact:true}).click();await expect.poll(()=>saved.length).toBe(2);expect(saved[1].settings.topicCloseAt).toBe('2099-12-22T23:59:59+07:00');expect(saved[1].settings.submissionOpenAt).toBe('2099-12-14T08:30:00+07:00');await expect(page.getByRole('alert')).toHaveCount(0);
  const after=await(await context.request.get(`${previewOrigin}/api/campaigns/${campaign}`,{headers})).json();for(const field of ['plan','studentGuide','lecturerGuide','studentFaq','lecturerFaq'])expect(after.campaign.settings[field]).toBe(meta.campaign.settings[field]);
  await page.screenshot({path:`${screenshots}/settings-no-duplicate-desktop.png`,fullPage:true});
  const links=page.getByRole('region',{name:'Các trang biên tập nội dung'});await links.getByRole('button',{name:'Cài đặt Kế hoạch',exact:true}).click();await expect(page.locator('textarea')).toHaveCount(1);await expect(page.locator('input[type=file]')).toHaveCount(1);await expect(page.getByRole('button',{name:'Lưu kế hoạch',exact:true})).toHaveCount(1);
  await feature(page,'settings');await page.setViewportSize({width:390,height:844});await expect(page.locator('textarea')).toHaveCount(0);expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false);await page.screenshot({path:`${screenshots}/settings-no-duplicate-mobile.png`,fullPage:true});expect(errors).toEqual([]);
 }finally{
  const current=await(await context.request.get(`${previewOrigin}/api/campaigns/${campaign}`,{headers})).json();
  await context.request.put(`${previewOrigin}/api/admin/campaigns/${campaign}/settings`,{headers,data:{expectedRevision:current.campaign.revision,settings:{topicCloseAt:'',submissionOpenAt:''}}});
  await context.close();
 }
});

test('student and lecturer guides are edited separately and displayed by role in project campaigns',async({browser})=>{
 const adminSession=await session(browser,'admin'),studentSession=await session(browser,'student'),lecturerSession=await session(browser,'lecturer');
 const campaign=adminSession.classes.find(c=>c.courseCode==='INT3132').campaignId;
 try{
  await adminSession.page.goto(`/#/campaigns/${campaign}?tab=guide-editor`);
  await expect(adminSession.page.getByRole('tab',{name:'Hướng dẫn Sinh viên',exact:true})).toHaveAttribute('aria-selected','true');
  await adminSession.page.getByRole('button',{name:'Khôi phục mặc định',exact:true}).click();
  await expect(adminSession.page.locator('textarea')).toContainText('Hướng dẫn sử dụng hệ thống cho Sinh viên — Nhóm học phần Thực hành nghiên cứu');
  await adminSession.page.getByRole('tab',{name:'Hướng dẫn Giảng viên',exact:true}).click();
  await adminSession.page.getByRole('button',{name:'Khôi phục mặc định',exact:true}).click();
  await expect(adminSession.page.locator('textarea')).toContainText('Hướng dẫn sử dụng hệ thống cho Giảng viên — Nhóm học phần Thực hành nghiên cứu');
  await adminSession.page.getByRole('button',{name:'Lưu hướng dẫn',exact:true}).click();
  await expect(adminSession.page.getByText('Đã lưu nội dung.',{exact:false})).toBeVisible();

  await studentSession.page.goto('/#/student-guide');
  await expect(studentSession.page).toHaveURL(/tab=guide/);
  await expect(studentSession.page.getByRole('heading',{name:'Hướng dẫn sử dụng',exact:true})).toBeVisible();
  await expect(studentSession.page.getByText('Hướng dẫn sử dụng hệ thống cho Sinh viên — Nhóm học phần Thực hành nghiên cứu')).toBeVisible();
  await expect(studentSession.page.getByRole('button',{name:'Cài đặt hướng dẫn',exact:true})).toHaveCount(0);

  await lecturerSession.page.goto(`/#/campaigns/${campaign}?tab=guide`);
  await expect(lecturerSession.page.getByText('Hướng dẫn sử dụng hệ thống cho Giảng viên — Nhóm học phần Thực hành nghiên cứu')).toBeVisible();
  await expect(lecturerSession.page.getByText('Hướng dẫn sử dụng hệ thống cho Sinh viên — Nhóm học phần Thực hành nghiên cứu')).toHaveCount(0);

  expect([...adminSession.errors,...studentSession.errors,...lecturerSession.errors]).toEqual([]);
 }finally{
  await Promise.all([adminSession.context.close(),studentSession.context.close(),lecturerSession.context.close()]);
 }
});

test('student Drive sharing check hard-blocks private links and lecturers preview PDF, slides and video inline',async({browser})=>{
 const svSession=await session(browser,'student'),lecSession=await session(browser,'lecturer'),adminSession=await session(browser,'admin');
 const c=svSession.classes.find(x=>x.courseCode==='INT3131')!,adminHeaders={Authorization:'Bearer '+adminSession.token};
 try{
  const own=await(await svSession.context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}/enrollments?classId=${c.id}`,{headers:{Authorization:'Bearer '+svSession.token}})).json();
  let rec=own.items[0];
  if(rec.lockedAt){
   const unlocked=await adminSession.context.request.put(`${previewOrigin}/api/admin/enrollments/${rec.id}/grade-lock`,{headers:adminHeaders,data:{expectedRevision:rec.revision,locked:false,reason:'Chuẩn bị kiểm thử Drive'}});
   if(unlocked.status()===200)rec=await unlocked.json();
  }
  if(rec.submissionLockedAt){
   const reopened=await adminSession.context.request.post(`${previewOrigin}/api/admin/enrollments/${rec.id}/submission/reopen`,{headers:adminHeaders,data:{expectedRevision:rec.revision,submissionUntil:'2099-01-01T00:00:00Z',reason:'Chuẩn bị kiểm thử Drive'}});
   if(reopened.status()===200)rec=await reopened.json();
  }

  await svSession.page.goto(`/#/campaigns/${c.campaignId}?tab=students&enrollmentId=${rec.id}`);
  await svSession.page.locator('input[name=pdf]').setInputFiles({name:'drive-check.pdf',mimeType:'application/pdf',buffer:pdf()});
  await svSession.page.getByRole('textbox',{name:'Link Google Drive slide',exact:true}).fill('https://docs.google.com/presentation/d/ok-slide-99/edit');
  await svSession.page.getByRole('textbox',{name:'Link Google Drive video demo',exact:true}).fill('https://drive.google.com/file/d/private-demo-99/view');
  await svSession.page.getByRole('button',{name:'Kiểm tra quyền chia sẻ',exact:true}).click();
  await expect(svSession.page.getByText('Slide_Bao_Cao.pptx',{exact:false})).toBeVisible();
  await expect(svSession.page.getByRole('alert').filter({hasText:'Không thể truy cập Video demo'})).toBeVisible();

  await svSession.page.getByRole('button',{name:'Xác nhận nộp bài',exact:true}).click();
  await expect(svSession.page.getByRole('alert').filter({hasText:'Không thể truy cập Video demo'}).first()).toBeVisible();

  await svSession.page.getByRole('textbox',{name:'Link Google Drive video demo',exact:true}).fill('https://drive.google.com/file/d/ok-demo-99/view');
  await svSession.page.getByRole('button',{name:'Kiểm tra quyền chia sẻ',exact:true}).click();
  await expect(svSession.page.getByText('Video_Demo.mp4',{exact:false})).toBeVisible();
  await svSession.page.getByRole('button',{name:'Xác nhận nộp bài',exact:true}).click();
  await expect(svSession.page.getByText('Đã lưu thành công.',{exact:false})).toBeVisible();

  // Lecturer previews PDF, Slides, and Video inline right beside the grading form.
  await lecSession.page.goto(`/#/campaigns/${c.campaignId}?tab=grades&classId=${c.id}`);
  await lecSession.page.getByRole('row').filter({hasText:'24020001'}).getByRole('button',{name:'Sinh viên An',exact:true}).click();
  await expect(lecSession.page.locator('iframe[title^="Báo cáo"]')).toBeVisible();
  await lecSession.page.getByRole('tab',{name:'Slide thuyết trình',exact:true}).click();
  await expect(lecSession.page.locator('iframe[src="https://docs.google.com/presentation/d/ok-slide-99/preview"]')).toBeVisible();
  await expect(lecSession.page.getByRole('link',{name:'Mở trong tab mới',exact:true})).toHaveAttribute('href','https://docs.google.com/presentation/d/ok-slide-99/edit');
  await lecSession.page.getByRole('tab',{name:'Video demo',exact:true}).click();
  await expect(lecSession.page.locator('iframe[src="https://drive.google.com/file/d/ok-demo-99/preview"]')).toBeVisible();
  await expect(lecSession.page.getByRole('link',{name:'Mở trong tab mới',exact:true})).toHaveAttribute('href','https://drive.google.com/file/d/ok-demo-99/view');

  // Lecturer opens the unified split grading modal from the student list and grades inline beside the preview.
  await lecSession.page.setViewportSize({width:1440,height:900});
  await lecSession.page.goto(`/#/campaigns/${c.campaignId}?tab=students`);
  const lecRow=lecSession.page.getByRole('row').filter({hasText:'24020001'}).filter({hasText:'INT3131'});
  await expect(lecRow.getByRole('button',{name:'Xem PDF',exact:true})).toHaveCount(0);
  await expect(lecRow.getByRole('button',{name:'Xem Slide',exact:true})).toHaveCount(0);
  await expect(lecRow.getByRole('button',{name:'Xem Video',exact:true})).toHaveCount(0);
  await lecRow.getByRole('button',{name:'Chấm điểm',exact:true}).click();
  const modal=lecSession.page.getByRole('dialog');
  await expect(modal.getByText('Sinh viên An',{exact:true})).toHaveCount(1);
  await expect(modal.getByText('24020001',{exact:true})).toHaveCount(1);
  const pdfFrame=modal.locator('iframe[title^="Báo cáo"]');
  await expect(pdfFrame).toBeVisible();
  const modalBox=(await modal.boundingBox())!;
  const frameBox=(await pdfFrame.boundingBox())!;
  expect(frameBox.height/modalBox.height).toBeGreaterThan(0.75);
  expect(frameBox.width/modalBox.width).toBeGreaterThan(0.68);
  await lecSession.page.screenshot({path:`${screenshots}/project-pdf-modal-desktop.png`});
  await modal.getByRole('tab',{name:'Video demo',exact:true}).click();
  await expect(modal.locator('iframe[src="https://drive.google.com/file/d/ok-demo-99/preview"]')).toBeVisible();
  await expect(modal.getByText('Nếu khung xem yêu cầu đăng nhập',{exact:false})).toHaveCount(0);
  await expect(modal.getByRole('spinbutton',{name:'Điểm GVHD',exact:true})).toBeVisible();
  await modal.getByRole('spinbutton',{name:'Điểm GVHD',exact:true}).fill('9.1');
  await modal.getByRole('textbox',{name:'Nhận xét chấm điểm',exact:true}).fill('Chấm trực tiếp trong hộp thoại chia đôi');
  await modal.getByRole('button',{name:'Lưu điểm',exact:true}).click();
  await expect(modal.locator('[data-toast-variant="success"]').filter({hasText:'Đã lưu điểm về Khoa.'})).toBeVisible();
  await expect(modal.getByText('9.1').first()).toBeVisible();
  const nextBtn=modal.getByRole('button',{name:'Sinh viên tiếp',exact:true});
  const prevBtn=modal.getByRole('button',{name:'Sinh viên trước',exact:true});
  await expect(prevBtn).toBeDisabled();
  await expect(nextBtn).toBeEnabled();
  await nextBtn.click();
  await expect(modal.getByText('INT3132 1',{exact:true})).toBeVisible();
  await expect(prevBtn).toBeEnabled();
  await prevBtn.click();
  await expect(modal.getByText('INT3131 1',{exact:true})).toBeVisible();
  await lecSession.page.keyboard.press('Escape');
  await expect(modal).toHaveCount(0);
  await expect(lecRow.getByRole('button',{name:'Đã chấm · 9.1',exact:true})).toBeVisible();

  expect([...svSession.errors,...lecSession.errors,...adminSession.errors]).toEqual([]);
 }finally{
  await Promise.all([svSession.context.close(),lecSession.context.close(),adminSession.context.close()]);
 }
});

test('campaign toggle allows project students to submit and lecturers to grade without advisor topic approval',async({browser})=>{
 const adminSession=await session(browser,'admin'),svSession=await session(browser,'student'),lecSession=await session(browser,'lecturer');
 const c=adminSession.classes.find(x=>x.courseCode==='INT3131')!,adminHeaders={Authorization:'Bearer '+adminSession.token};
 try{
  // Prepare a clean unlocked record for student 24020001 in INT3131
  const own=await(await svSession.context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}/enrollments?classId=${c.id}`,{headers:{Authorization:'Bearer '+svSession.token}})).json();
  let rec=own.items[0];
  if(rec.lockedAt){
   const unlocked=await adminSession.context.request.put(`${previewOrigin}/api/admin/enrollments/${rec.id}/grade-lock`,{headers:adminHeaders,data:{expectedRevision:rec.revision,locked:false,reason:'Chuẩn bị kiểm thử'}});
   if(unlocked.status()===200)rec=await unlocked.json();
  }
  if(rec.submissionLockedAt){
   const reopened=await adminSession.context.request.post(`${previewOrigin}/api/admin/enrollments/${rec.id}/submission/reopen`,{headers:adminHeaders,data:{expectedRevision:rec.revision,submissionUntil:'2099-01-01T00:00:00Z',reason:'Chuẩn bị kiểm thử'}});
   if(reopened.status()===200)rec=await reopened.json();
  }

  // Admin enables allowSubmitWithoutTopicApproval in campaign settings
  await adminSession.page.goto(`/#/campaigns/${c.campaignId}?tab=settings`);
  const toggle=adminSession.page.getByLabel('Cho phép sinh viên nộp bài không cần GVHD duyệt đề tài',{exact:true});
  await expect(toggle).not.toBeChecked();
  await toggle.check({force:true});
  await adminSession.page.getByRole('button',{name:'Lưu thiết lập nhóm môn',exact:true}).click();
  await expect(toggle).toBeChecked();

  // Student edits topic (becomes pending, NOT approved) and immediately submits
  await svSession.page.goto(`/#/campaigns/${c.campaignId}?tab=students&enrollmentId=${rec.id}`);
  await svSession.page.getByRole('button',{name:/^1?\s*Đề tài/}).click();
  if(await svSession.page.getByRole('button',{name:'Đổi tên đề tài',exact:true}).count()){
   await svSession.page.getByRole('button',{name:'Đổi tên đề tài',exact:true}).click();
  }
  await svSession.page.getByRole('textbox',{name:'Tên đề tài',exact:true}).fill('Đề tài nộp trực tiếp không cần duyệt');
  await svSession.page.getByRole('button',{name:'Lưu tên đề tài',exact:true}).click();
  await expect(svSession.page.getByText('Đã lưu thành công.',{exact:false})).toBeVisible();

  await svSession.page.getByRole('button',{name:/Nộp báo cáo/}).click();
  await expect(svSession.page.getByText('Cho phép nộp bài trực tiếp:',{exact:false})).toBeVisible();
  await expect(svSession.page.locator('input[name=pdf]')).toBeEnabled();
  await svSession.page.locator('input[name=pdf]').setInputFiles({name:'direct-submit.pdf',mimeType:'application/pdf',buffer:pdf()});
  await svSession.page.getByRole('textbox',{name:'Link Google Drive slide',exact:true}).fill('https://docs.google.com/presentation/d/direct-slide/edit');
  await svSession.page.getByRole('textbox',{name:'Link Google Drive video demo',exact:true}).fill('https://drive.google.com/file/d/direct-demo/view');
  await svSession.page.getByRole('button',{name:'Xác nhận nộp bài',exact:true}).click();
  await expect(svSession.page.getByText('Đã lưu thành công.',{exact:false})).toBeVisible();

  // Lecturer can grade non-zero directly even though topicReview is still pending
  await lecSession.page.goto(`/#/campaigns/${c.campaignId}?tab=grades&classId=${c.id}`);
  await lecSession.page.getByRole('row').filter({hasText:'24020001'}).getByRole('button',{name:'Sinh viên An',exact:true}).click();
  await expect(lecSession.page.getByRole('spinbutton',{name:'Điểm GVHD',exact:true})).toHaveAttribute('max','10');
  await lecSession.page.getByRole('spinbutton',{name:'Điểm GVHD',exact:true}).fill('8.6');
  await lecSession.page.getByRole('textbox',{name:'Nhận xét chấm điểm',exact:true}).fill('Chấm hợp lệ khi không cần duyệt đề tài');
  await lecSession.page.getByRole('button',{name:'Lưu điểm',exact:true}).click();
  await expect(lecSession.page.getByText('Đã lưu điểm về Khoa.',{exact:false})).toBeVisible();

  // After GVHD grades a valid submission, the pending topic is automatically approved
  await lecSession.page.goto(`/#/campaigns/${c.campaignId}?tab=students&classId=${c.id}`);
  await expect(lecSession.page.getByRole('row').filter({hasText:'24020001'}).getByText('Đã duyệt',{exact:true})).toBeVisible();

  expect([...adminSession.errors,...svSession.errors,...lecSession.errors]).toEqual([]);
 }finally{
  // Restore default strict setting in fixture
  const meta=await(await adminSession.context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}`,{headers:adminHeaders})).json();
  await adminSession.context.request.put(`${previewOrigin}/api/admin/campaigns/${c.campaignId}/settings`,{headers:adminHeaders,data:{expectedRevision:meta.campaign.revision,settings:{allowSubmitWithoutTopicApproval:false}}});
  await Promise.all([adminSession.context.close(),svSession.context.close(),lecSession.context.close()]);
 }
});

test('global floating toasts display success, error and dismiss controls across settings and profile',async({browser})=>{
 const {page,context,classes,token,errors}=await session(browser,'admin');
 const c=classes.find(x=>x.courseCode==='INT3132')!,headers={Authorization:'Bearer '+token};
 const before=(await(await context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}`,{headers})).json()).campaign.settings;
 try{
  await page.goto(`/#/campaigns/${c.campaignId}?tab=settings`);
  await page.getByLabel('Khai đề tài — Mở lúc',{exact:true}).fill('2099-12-25T10:00');
  await page.getByLabel('Khai đề tài — Đóng lúc',{exact:true}).fill('2099-12-20T10:00');
  await page.getByRole('button',{name:'Lưu thiết lập nhóm môn',exact:true}).click();
  const errorToast=page.locator('[data-toast-variant="error"]');
  await expect(errorToast).toBeVisible();
  await expect(errorToast).toContainText('Thời điểm mở phải trước thời điểm đóng');
  await errorToast.getByRole('button',{name:'Đóng thông báo',exact:true}).click();
  await expect(errorToast).toHaveCount(0);

  await page.getByLabel('Khai đề tài — Mở lúc',{exact:true}).fill('2099-12-10T08:00');
  await page.getByLabel('Khai đề tài — Đóng lúc',{exact:true}).fill('2099-12-20T23:59:59');
  await page.getByRole('button',{name:'Lưu thiết lập nhóm môn',exact:true}).click();
  const successToast=page.locator('[data-toast-variant="success"]');
  await expect(successToast).toBeVisible();
  await expect(successToast).toContainText('Đã lưu thiết lập nhóm môn.');

  await page.goto('/#/profile');
  await page.getByRole('button',{name:'Lưu Hồ sơ',exact:true}).click();
  await expect(page).toHaveURL(/\/#\/$/);
  await expect(page.locator('[data-toast-variant="success"]').filter({hasText:'Đã lưu hồ sơ cá nhân.'})).toBeVisible();
  expect(errors).toEqual([]);
 }finally{
  const meta=(await(await context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}`,{headers})).json()).campaign;
  await context.request.put(`${previewOrigin}/api/admin/campaigns/${c.campaignId}/settings`,{headers,data:{expectedRevision:meta.revision,settings:{topicOpenAt:before.topicOpenAt,topicCloseAt:before.topicCloseAt}}});
  await context.close();
 }
});

test('project student list and grading tables sort via backend query params and cycle sort directions',async({browser})=>{
 const {page,context,classes,errors}=await session(browser,'admin');
 const c=classes.find(x=>x.courseCode==='INT3132')!;
 try{
  await page.goto(`/#/campaigns/${c.campaignId}?tab=students&classId=${c.id}`);
  const studentHeader=page.getByRole('columnheader',{name:'Sinh viên',exact:true});
  await expect(studentHeader).toHaveAttribute('aria-sort','none');
  await studentHeader.getByRole('button',{name:'Sinh viên',exact:true}).click();
  await expect(studentHeader).toHaveAttribute('aria-sort','ascending');
  await expect(page).toHaveURL(/sort=student&dir=asc/);
  const firstAsc=await page.locator('tbody tr').first().innerText();
  await studentHeader.getByRole('button',{name:'Sinh viên',exact:true}).click();
  await expect(studentHeader).toHaveAttribute('aria-sort','descending');
  await expect(page).toHaveURL(/sort=student&dir=desc/);
  const firstDesc=await page.locator('tbody tr').first().innerText();
  expect(firstDesc).not.toBe(firstAsc);
  await studentHeader.getByRole('button',{name:'Sinh viên',exact:true}).click();
  await expect(studentHeader).toHaveAttribute('aria-sort','none');
  await expect(page).not.toHaveURL(/sort=/);

  await feature(page,'grades');
  const finalHeader=page.getByRole('columnheader',{name:'Tổng kết',exact:true});
  await expect(finalHeader).toHaveAttribute('aria-sort','none');
  await finalHeader.getByRole('button',{name:'Tổng kết',exact:true}).click();
  await expect(finalHeader).toHaveAttribute('aria-sort','descending');
  await expect(page).toHaveURL(/sort=finalScore&dir=desc/);
  await finalHeader.getByRole('button',{name:'Tổng kết',exact:true}).click();
  await expect(finalHeader).toHaveAttribute('aria-sort','ascending');
  await expect(page).toHaveURL(/sort=finalScore&dir=asc/);

  // Admin filter popover provides separate GVHD / Đồng HD and GVNX selectors
  await page.getByRole('button',{name:/^Bộ lọc/}).click();
  const filterDialog=page.getByRole('dialog',{name:'Bộ lọc danh sách'});
  await expect(filterDialog.getByLabel('GVHD / Đồng HD',{exact:true})).toBeVisible();
  await expect(filterDialog.getByLabel('GVNX',{exact:true})).toBeVisible();
  const reviewerSelect=filterDialog.getByLabel('GVNX',{exact:true});
  const firstReviewerVal=await reviewerSelect.locator('option').nth(1).getAttribute('value');
  await reviewerSelect.selectOption(firstReviewerVal!);
  await filterDialog.getByRole('button',{name:'Áp dụng',exact:true}).click();
  await expect(page).toHaveURL(new RegExp(`reviewerId=${firstReviewerVal}`));

  // Search box also matches lecturer names (GVHD & GVNX)
  await page.getByRole('button',{name:/^Bộ lọc/}).click();
  await page.getByRole('dialog',{name:'Bộ lọc danh sách'}).getByRole('button',{name:'Xóa bộ lọc',exact:true}).click();
  const firstLecturerText=await page.locator('tbody tr').first().locator('td').nth(3).innerText();
  const lecturerToken=firstLecturerText.split('\n')[0].replace(/^GVHD:\s*/,'').trim().split(/\s+/).slice(-2).join(' ');
  await page.getByLabel('Tìm sinh viên',{exact:true}).fill(lecturerToken);
  await expect(page).toHaveURL(new RegExp(`q=${encodeURIComponent(lecturerToken).replace(/%20/g,'(\\+|%20)')}`));
  await expect(page.locator('tbody tr').first()).toContainText(lecturerToken);
  expect(errors).toEqual([]);
 }finally{
  await context.close();
 }
});

test('lecturer distinguishes advising vs reviewing roles with quick filter pills, visual badges and personalized Bảng điểm KPIs',async({browser})=>{
 const {page,context,classes,errors}=await session(browser,'lecturer');
 const c=classes.find(x=>x.courseCode==='INT3132')!;
 try{
  await page.goto(`/#/campaigns/${c.campaignId}?tab=students`);
  const roleGroup=page.getByRole('group',{name:'Vai trò của tôi',exact:true});
  await expect(roleGroup).toBeVisible();
  await expect(roleGroup.getByRole('button',{name:/^Tất cả/})).toHaveAttribute('aria-pressed','true');
  await expect(roleGroup.getByRole('button',{name:/^Hướng dẫn/})).toBeVisible();
  await expect(roleGroup.getByRole('button',{name:/^Nhận xét/})).toBeVisible();
  await expect(page.getByRole('button',{name:/^Chưa chấm/})).toBeVisible();

  await roleGroup.getByRole('button',{name:/^Hướng dẫn/}).click();
  await expect(page).toHaveURL(/myRole=primary/);
  await expect(roleGroup.getByRole('button',{name:/^Hướng dẫn/})).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('tbody tr').first()).toContainText('GVHD');

  await page.getByRole('button',{name:/^Chưa chấm/}).click();
  await expect(page).toHaveURL(/gradeStatus=myMissing/);
  await page.getByRole('button',{name:/^Chưa chấm/}).click();
  await expect(page).not.toHaveURL(/gradeStatus=myMissing/);

  await feature(page,'grades');
  await expect(page.locator('main h1')).toHaveText('Bảng điểm');
  const kpiBox=page.locator('[aria-label="Tiến độ chấm điểm của tôi"]');
  await expect(kpiBox).toBeVisible();
  await expect(kpiBox.getByRole('button',{name:/Hướng dẫn/})).toBeVisible();
  await expect(kpiBox.getByRole('button',{name:/Nhận xét/})).toBeVisible();
  await kpiBox.getByRole('button',{name:/Hướng dẫn/}).click();
  await expect(page).toHaveURL(/myRole=primary/);
  expect(errors).toEqual([]);
 }finally{
  await context.close();
 }
});

test('admin controls automatic notifications in popup dialog and sends targeted announcements to individuals or lecturers',async({browser})=>{
 const {page,context,classes,token,errors}=await session(browser,'admin');
 const c=classes.find(x=>x.courseCode==='INT3132')!,headers={Authorization:'Bearer '+token};
 const before=(await(await context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}`,{headers})).json()).campaign.settings.autoNotifications;
 try{
  await page.goto(`/#/campaigns/${c.campaignId}?tab=announcements`);
  // Composer is immediately visible while auto-notification popup is closed by default
  await expect(page.getByRole('heading',{name:'Soạn thông báo nhóm môn',exact:true})).toBeVisible();
  await expect(page.getByRole('dialog',{name:'Thông báo và email tự động',exact:true})).toHaveCount(0);

  // Open auto-notifications popup, toggle modes, save and verify persistence via deep-link panel param
  await page.getByRole('button',{name:/Thông báo tự động/}).click();
  const dialog=page.getByRole('dialog',{name:'Thông báo và email tự động',exact:true});
  await expect(dialog).toBeVisible();

  const gradingGroup=dialog.getByRole('radiogroup',{name:'Nhắc hạn chấm điểm',exact:true});
  await expect(gradingGroup.getByRole('radio',{name:'Tắt',exact:true})).toHaveAttribute('aria-checked','true');
  await gradingGroup.getByRole('radio',{name:'Chỉ Web',exact:true}).click();
  const evalGroup=dialog.getByRole('radiogroup',{name:'Hoàn tất đánh giá',exact:true});
  await evalGroup.getByRole('radio',{name:'Chỉ Web',exact:true}).click();

  await dialog.getByRole('button',{name:'Lưu cấu hình tự động',exact:true}).click();
  await expect(page.locator('[data-toast-variant="success"]').filter({hasText:'Đã lưu cấu hình thông báo tự động.'})).toBeVisible();
  await dialog.getByRole('button',{name:'Đóng',exact:true}).click();
  await expect(dialog).toHaveCount(0);

  await page.goto(`/#/campaigns/${c.campaignId}?tab=announcements&panel=auto-notifications`);
  const reopened=page.getByRole('dialog',{name:'Thông báo và email tự động',exact:true});
  await expect(reopened).toBeVisible();
  await expect(reopened.getByRole('radiogroup',{name:'Nhắc hạn chấm điểm',exact:true}).getByRole('radio',{name:'Chỉ Web',exact:true})).toHaveAttribute('aria-checked','true');
  await expect(reopened.getByRole('radiogroup',{name:'Hoàn tất đánh giá',exact:true}).getByRole('radio',{name:'Chỉ Web',exact:true})).toHaveAttribute('aria-checked','true');
  await reopened.getByRole('button',{name:'Đóng',exact:true}).click();
  await expect(reopened).toHaveCount(0);

  // Send targeted announcement to a single specific lecturer via "Cá nhân cụ thể"
  const audienceGroup=page.getByRole('radiogroup',{name:'Đối tượng nhận thông báo',exact:true});
  await audienceGroup.getByRole('radio',{name:'Cá nhân cụ thể',exact:true}).click();
  await page.getByLabel('Tìm sinh viên hoặc giảng viên',{exact:true}).fill('alpha');
  await page.locator('label').filter({hasText:'alpha@vnu.edu.vn'}).click();
  await page.getByLabel('Tiêu đề thông báo',{exact:true}).fill('Nhắc riêng một giảng viên');
  await page.getByLabel('Nội dung thông báo',{exact:true}).fill('Nội dung gửi riêng cho TS. Alpha.');
  await page.getByRole('button',{name:'Xem trước người nhận',exact:true}).click();
  await expect(page.getByText('Kiểm tra trước khi gửi · 1 người nhận',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Xác nhận gửi thông báo',exact:true}).click();
  await expect(page.getByText('Đã tạo thông báo thành công cho 1 người nhận.',{exact:true})).toBeVisible();

  // Notification history table on the same tab shows the newly created notification, expands body, and allows deletion
  const history=page.locator('section[aria-label="Danh sách thông báo đã tạo"]');
  await expect(history).toBeVisible();
  const row=history.locator('tbody tr').filter({hasText:'Nhắc riêng một giảng viên'}).first();
  await expect(row).toBeVisible();
  await row.getByRole('button',{name:/Nhắc riêng một giảng viên/}).click();
  await expect(row).toContainText('Nội dung gửi riêng cho TS. Alpha.');
  await row.getByRole('button',{name:'Xóa thông báo',exact:true}).click();
  await expect(history.locator('tbody tr').filter({hasText:'Nhắc riêng một giảng viên'})).toHaveCount(0);

  expect(errors).toEqual([]);
 }finally{
  const meta=await(await context.request.get(`${previewOrigin}/api/campaigns/${c.campaignId}`,{headers})).json();
  await context.request.put(`${previewOrigin}/api/admin/campaigns/${c.campaignId}/settings`,{headers,data:{expectedRevision:meta.campaign.revision,settings:{autoNotifications:before}}});
  await context.close();
 }
});
