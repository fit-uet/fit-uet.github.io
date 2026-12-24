import {useEffect,useRef,useState} from 'react';
import {CheckCircle2,ClipboardCheck,Lock} from 'lucide-react';
import {Button,FormField,SortableTh,cycleSort,toast,type SortDirection,type SortState} from '../../shared/ui';
import type {EnrollmentView} from '../../shared/academic';
import {academicApi,academicDownload} from './client';
import {academicInput} from './form';
import {CampaignToolbarActions,useCampaignLayout} from './CampaignLayoutContext';
import {gradeNames,projectVersionResult,type CampaignRecordPage} from './campaignPresentation';
import {RecordBadge} from './CampaignRecords';
import {HighlightedLecturerNames,LecturerRoleBadges,RoleFilterBar,lecturerRowAccentClass} from './LecturerRoleControls';
import {SubmissionBundleView} from './SubmissionBundleView';
import {useProjectNavigationGuard} from './useProjectNavigationGuard';

export function ProjectGrading({token,page,refresh}:{token:string;page:CampaignRecordPage|null;refresh:()=>Promise<void>}){
 const {meta,query,editQuery,actor}=useCampaignLayout()!;
 const admin=actor.role==='admin';
 const selfLecturerId=!admin?meta.lecturers.find(l=>l.email.toLowerCase()===actor.email.toLowerCase())?.id:undefined;
 const selected=query.get('enrollmentId')||'';
 const exportFile=()=>{const filters=new URLSearchParams(query);for(const k of ['tab','view','page','enrollmentId','panel'])filters.delete(k);if(query.get('view')==='lecturer')filters.set('lecturerId',String(selfLecturerId??-1));academicDownload(token,`/api/campaigns/${meta.campaign.id}/exports/grades.xlsx?${filters}`,'bang-diem-du-an.xlsx').catch(e=>toast.error(e.message||'Xuất bảng điểm thất bại.'));};
 const select=(id:string,pageNumber=page?.page||1)=>editQuery({enrollmentId:id,panel:'grades',page:String(pageNumber)});
 const move=async(direction:number)=>{
  if(!page)return;const index=page.items.findIndex(e=>e.id===selected),next=page.items[index+direction];
  if(next){select(next.id);return;}
  const target=page.page+direction;if(target<1||target>page.totalPages)return;
  const filters=new URLSearchParams(query);for(const k of ['tab','view','enrollmentId','panel'])filters.delete(k);filters.set('page',String(target));filters.set('projection','grades');
  if(query.get('view')==='lecturer')filters.set('lecturerId',String(selfLecturerId??-1));
  const rows=await academicApi<CampaignRecordPage>(token,`/api/campaigns/${meta.campaign.id}/enrollments?${filters}`,'GET',undefined,undefined,{scope:`${actor.id}:${actor.role}:${meta.campaign.id}`});
  const row=direction>0?rows.items[0]:rows.items.at(-1);if(row)select(row.id,target);
 };
 const index=page?.items.findIndex(e=>e.id===selected)??-1;
 const sortKey=query.get('sort')||'';
 const sortState:SortState=sortKey?{key:sortKey,dir:query.get('dir')==='desc'?'desc':'asc'}:null;
 const handleSort=(key:string,defaultDir:SortDirection)=>{const next=cycleSort(sortState,key,defaultDir);editQuery({sort:next?.key||'',dir:next?.dir||'',page:''});};
 const myRole=query.get('myRole')||'';
 const gradeStatus=query.get('gradeStatus')||'';
 const roleSummary=page?.roleSummary;
 return <section aria-label="Bảng điểm" className="space-y-4">
  <CampaignToolbarActions><Button size="sm" onClick={exportFile}>Xuất bảng điểm XLSX</Button></CampaignToolbarActions>
  {selected?<ProjectGradingEditor key={`${meta.campaign.id}:${actor.role}:${selected}`} token={token} id={selected} rowRevision={page?.items.find(e=>e.id===selected)?.revision} refresh={refresh}
    previous={!!page&&(index>0||page.page>1)} next={!!page&&(index>=0&&index<page.items.length-1||page.page<page.totalPages)} move={move} close={()=>editQuery({enrollmentId:'',panel:''})}/>:<>
   {!admin&&roleSummary?(
    <div aria-label="Tiến độ chấm điểm của tôi" className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs">
     {(() => {
      const primaryRemaining=Math.max(0,roleSummary.primary-roleSummary.primaryGraded);
      const reviewerRemaining=Math.max(0,roleSummary.reviewer-roleSummary.reviewerGraded);
      const primaryActive=myRole==='primary';
      const reviewerActive=myRole==='reviewer';
      return <>
       <button
        type="button"
        onClick={()=>editQuery({myRole:'primary',gradeStatus:primaryRemaining>0&&!(primaryActive&&gradeStatus==='myMissing')?'myMissing':'',page:'',enrollmentId:'',panel:''})}
        className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${primaryActive?'border-[#034ea1] bg-blue-50/70 ring-1 ring-blue-200':'border-slate-200 bg-white hover:border-blue-300 hover:bg-blue-50/30'}`}
       >
        <p className="font-semibold text-[#034ea1]">Chấm GVHD — 60%</p>
        <strong className="mt-1 block text-lg tabular-nums text-slate-900">{roleSummary.primaryGraded} / {roleSummary.primary}</strong>
        <p className={`mt-0.5 text-[11px] ${primaryRemaining>0?'font-medium text-amber-700':'text-emerald-700'}`}>
         {roleSummary.primary===0?'Không có SV hướng dẫn':primaryRemaining>0?`Còn ${primaryRemaining} chưa chấm · Nhấn để lọc`:'Đã chấm đủ ✓'}
        </p>
       </button>
       <button
        type="button"
        onClick={()=>editQuery({myRole:'reviewer',gradeStatus:reviewerRemaining>0&&!(reviewerActive&&gradeStatus==='myMissing')?'myMissing':'',page:'',enrollmentId:'',panel:''})}
        className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${reviewerActive?'border-violet-600 bg-violet-50/70 ring-1 ring-violet-200':'border-slate-200 bg-white hover:border-violet-300 hover:bg-violet-50/30'}`}
       >
        <p className="font-semibold text-violet-700">Chấm GVNX — 40%</p>
        <strong className="mt-1 block text-lg tabular-nums text-slate-900">{roleSummary.reviewerGraded} / {roleSummary.reviewer}</strong>
        <p className={`mt-0.5 text-[11px] ${reviewerRemaining>0?'font-medium text-amber-700':'text-emerald-700'}`}>
         {roleSummary.reviewer===0?'Không có SV nhận xét':reviewerRemaining>0?`Còn ${reviewerRemaining} chưa chấm · Nhấn để lọc`:'Đã chấm đủ ✓'}
        </p>
       </button>
       <button
        type="button"
        onClick={()=>editQuery({myRole:'',gradeStatus:gradeStatus==='complete'?'':'complete',page:'',enrollmentId:'',panel:''})}
        className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${gradeStatus==='complete'?'border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-200':'border-slate-200 bg-white hover:border-slate-300'}`}
       >
        <p className="text-slate-500 font-medium">Đủ hai phần điểm</p>
        <strong className="mt-1 block text-lg tabular-nums text-slate-900">{roleSummary.completed} / {roleSummary.all}</strong>
        <p className="mt-0.5 text-[11px] text-slate-500">Đã có tổng kết 60/40</p>
       </button>
       <button
        type="button"
        onClick={()=>editQuery({myRole:'',gradeStatus:gradeStatus==='locked'?'':'locked',page:'',enrollmentId:'',panel:''})}
        className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${gradeStatus==='locked'?'border-slate-500 bg-slate-100 ring-1 ring-slate-300':'border-slate-200 bg-white hover:border-slate-300'}`}
       >
        <p className="text-slate-500 font-medium">Đã khóa điểm</p>
        <strong className="mt-1 block text-lg tabular-nums text-slate-900">{roleSummary.locked} / {roleSummary.all}</strong>
        <p className="mt-0.5 text-[11px] text-slate-500">Khoa đã chốt điểm</p>
       </button>
      </>;
     })()}
    </div>
   ):page?.gradingSummary?<div aria-label="Tiến độ chấm điểm" className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">{[['GVHD đã nộp',page.gradingSummary.advisorSubmitted],['GVNX đã nộp',page.gradingSummary.reviewerSubmitted],['Đủ hai phần điểm',page.gradingSummary.completed],['Đã khóa',page.gradingSummary.locked]].map(([label,value])=><div key={label} className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-slate-500">{label}</p><strong className="block text-lg mt-1">{value} / {page.total}</strong></div>)}</div>:null}
   {!admin&&(
    <RoleFilterBar
     summary={roleSummary}
     myRole={myRole}
     gradeStatus={gradeStatus}
     onSelectRole={role=>editQuery({myRole:role,page:'',enrollmentId:'',panel:''})}
     onToggleMyMissing={()=>editQuery({gradeStatus:gradeStatus==='myMissing'?'':'myMissing',page:'',enrollmentId:'',panel:''})}
    />
   )}
   <p className="text-xs text-slate-500">Chọn sinh viên hoặc nút chấm điểm tương ứng để mở báo cáo và nhập đánh giá (tỷ trọng: GVHD 60%, GVNX 40%).</p>
   <div className="overflow-hidden rounded-xl border border-slate-200 bg-white"><div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr>{([
     ['Sinh viên','student','asc'],
     ['Học phần/lớp','class','asc'],
     ['Bài nộp','submission','desc'],
     ['GVHD / GVNX','advisor','asc'],
     ['Điểm GVHD — 60%','advisorScore','desc'],
     ['Điểm GVNX — 40%','reviewerScore','desc'],
     ['Tổng kết','finalScore','desc'],
   ] as const).map(([label,key,defaultDir])=><SortableTh key={label} label={label} sortKey={key} defaultDir={defaultDir} sort={sortState} onSort={handleSort} className="whitespace-nowrap p-3 font-semibold"/>)}</tr></thead><tbody className="divide-y divide-slate-100">{page?.items.map(e=>{
    const pair=e.evaluations?.[e.versions.at(-1)!.id]||{},v=e.versions.at(-1)!;
    const isMyPrimary=!admin&&e.myAssignment.includes('primary');
    const isMyReviewer=!admin&&e.myAssignment.includes('reviewer');
    const renderScoreCell=(isMine:boolean,score:number|undefined,tone:'blue'|'violet')=>{
     if(!e.canSeeGrades)return '—';
     if(!isMine)return <span className="tabular-nums text-slate-700">{score!=null?score.toFixed(1):'—'}</span>;
     if(score!=null){
      return <button type="button" onClick={()=>select(e.id)} title={e.lockedAt?'Điểm đã khóa · Nhấn để xem lại':'Bạn đã chấm · Nhấn để xem lại hoặc chỉnh sửa'} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors cursor-pointer tabular-nums">{e.lockedAt?<Lock size={12}/>:<CheckCircle2 size={12}/>}{score.toFixed(1)}</button>;
     }
     return <button type="button" onClick={()=>select(e.id)} className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition-colors cursor-pointer ${tone==='blue'?'border-blue-200 bg-blue-50 text-[#034ea1] hover:bg-blue-100':'border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100'}`}><ClipboardCheck size={12}/>Chấm điểm</button>;
    };
    return <tr key={e.id} id={'project-grade-row-'+e.id} className="hover:bg-blue-50/30"><td className={`min-w-44 p-3 align-top ${lecturerRowAccentClass(e.myAssignment, !admin)}`}><button type="button" className="font-semibold text-[#034ea1] underline text-left cursor-pointer" onClick={()=>select(e.id)}>{e.name}</button><p className="text-slate-500 mt-1">{e.studentId}</p>{!admin&&<LecturerRoleBadges roles={e.myAssignment}/>}</td>
     <td className="p-3 align-top whitespace-nowrap">{e.courseCode}<p className="text-slate-500">{e.classCode}</p></td>
     <td className="p-3 align-top"><RecordBadge tone={e.topicPermissions?.requiresResubmission||e.needsRevision?'warning':v.state==='submitted'?'success':'neutral'}>{e.topicPermissions?.requiresResubmission||e.needsRevision?'Cần nộp lại':v.state==='submitted'?'Đã nộp':'Chưa nộp đủ'}</RecordBadge></td>
     <td className="min-w-44 p-3 align-top"><p><HighlightedLecturerNames enrollment={e} lecturers={meta.lecturers} role="primary" selfLecturerId={selfLecturerId}/></p><p className="text-slate-500 mt-1">GVNX: <HighlightedLecturerNames enrollment={e} lecturers={meta.lecturers} role="reviewer" selfLecturerId={selfLecturerId}/></p></td>
     <td className="p-3 align-top whitespace-nowrap">{renderScoreCell(isMyPrimary,pair.advisor?.score,'blue')}</td>
     <td className="p-3 align-top whitespace-nowrap">{renderScoreCell(isMyReviewer,pair.reviewer?.score,'violet')}</td>
     <td className="p-3 align-top"><strong>{e.canSeeGrades?(e.finalScore?.toFixed(1)??'—'):'—'}</strong>{e.canSeeGrades&&<p className="text-slate-500 mt-1">{gradeNames[e.gradeStatus]}</p>}</td>
    </tr>;
   })}</tbody></table></div>{!page?<p role="status" className="p-8 text-center">Đang tải bảng điểm…</p>:!page.items.length?<p className="p-8 text-center">Không có sinh viên trong bộ lọc.</p>:null}
    <div className="border-t p-3 flex flex-wrap justify-between gap-2 text-xs text-slate-500"><span>{page?`${page.total} lần học · ${page.studentCount} sinh viên`:'Đang tải…'}</span><div className="flex items-center gap-2"><Button size="sm" disabled={!page||page.page<=1} onClick={()=>editQuery({page:String(page!.page-1)})}>Trước</Button><span>{page?.page||1}/{page?.totalPages||1}</span><Button size="sm" disabled={!page||page.page>=page.totalPages} onClick={()=>editQuery({page:String(page!.page+1)})}>Sau</Button></div></div>
   </div>
  </>}
 </section>;
}

function ProjectGradingEditor({token,id,rowRevision,refresh,previous,next,move,close}:{token:string;id:string;rowRevision?:number;refresh:()=>Promise<void>;previous:boolean;next:boolean;move:(direction:number)=>Promise<void>;close:()=>void}){
 const {meta,actor}=useCampaignLayout()!;
 const [desktop,setDesktop]=useState(()=>window.matchMedia('(min-width: 1024px)').matches);
 useEffect(()=>{const media=window.matchMedia('(min-width: 1024px)'),change=()=>setDesktop(media.matches);media.addEventListener('change',change);return()=>media.removeEventListener('change',change);},[]);
 const [data,setData]=useState<EnrollmentView|null>(null),[viewed,setViewed]=useState(''),[score,setScore]=useState(''),[comment,setComment]=useState(''),[busy,setBusy]=useState(false),[approving,setApproving]=useState(false),[loading,setLoading]=useState(true),[mobile,setMobile]=useState<'report'|'grade'>('grade'),[reload,setReload]=useState(0),[stale,setStale]=useState(false);
 const baseline=useRef({score:'',comment:''});const dirty=score!==baseline.current.score||comment!==baseline.current.comment;
 const currentState=useRef({dirty,data});currentState.current={dirty,data};
 const roleFor=(e:EnrollmentView)=>e.myAssignment.includes('primary')?'advisor':e.myAssignment.includes('reviewer')?'reviewer':null;
 const install=(e:EnrollmentView)=>{
  setData(e);setViewed(e.versions.at(-1)!.id);const role=roleFor(e),evaluation=role?e.evaluations?.[e.versions.at(-1)!.id]?.[role]:null;
  baseline.current={score:evaluation?.score==null?'':String(evaluation.score),comment:evaluation?.comment||''};setScore(baseline.current.score);setComment(baseline.current.comment);setStale(false);
 };
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);
  academicApi<EnrollmentView>(token,`/api/enrollments/${id}`,'GET',undefined,controller.signal,{scope:`${actor.id}:${actor.role}:${meta.campaign.id}`}).then(e=>{
   if(controller.signal.aborted)return;
   if(currentState.current.dirty){if(e.revision!==currentState.current.data?.revision)setStale(true);return;}
   install(e);
  }).catch(e=>{if(e.name!=='AbortError'){toast.error(e.message||'Không tải được hồ sơ.');if(e.status===403||e.status===401)setData(null);}}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[token,id,rowRevision,reload,actor.id,actor.role,meta.campaign.id]);
 const discard=()=>{setScore(baseline.current.score);setComment(baseline.current.comment);};
 const save=async()=>{
  if(!data||busy||loading||stale)return false;const role=roleFor(data);if(!role)return false;
  if(!dirty)return true;
  if(score===''||!Number.isFinite(Number(score))||Number(score)<0||Number(score)>10){toast.warning('Nhập điểm trong khoảng 0–10.');return false;}
  if(Number(score)===0&&!comment.trim()){toast.warning('Điểm 0 cần nhận xét / lý do.');return false;}
  setBusy(true);
  try{const result=await academicApi<EnrollmentView>(token,`/api/enrollments/${id}/project-evaluations/${role}`,'PUT',{score:Number(score),comment,submissionVersionId:data.versions.at(-1)!.id,expectedRevision:data.revision});install(result);try{await refresh();toast.success('Đã lưu điểm về Khoa.');}catch{toast.warning('Đã lưu điểm về Khoa. Chưa tải lại được danh sách; dùng Tải lại để cập nhật.');}return true;}
  catch(e:any){if(['REVISION_CONFLICT','VERSION_CONFLICT','STALE_PREVIEW'].includes(e.data?.error?.code)){setStale(true);toast.warning(e.message||'Hồ sơ đã thay đổi ở phiên khác.');}else{toast.error(e.message||'Lưu điểm thất bại.');}return false;}finally{setBusy(false);}
 };
 const {dialog,guard,proceed}=useProjectNavigationGuard(dirty||busy,save,discard,'Bạn có điểm hoặc nhận xét chưa lưu cho sinh viên đang chọn.',busy);
 const run=async(fn:()=>Promise<void>,successMsg?:string)=>{setBusy(true);try{await fn();await refresh();setReload(n=>n+1);if(successMsg)toast.success(successMsg);}catch(e:any){toast.error(e.message||'Thao tác thất bại.');}finally{setBusy(false);}};
 const approveTopic=async()=>{
  if(!data||approving||busy)return;
  setApproving(true);
  try{
   const updated=await academicApi<EnrollmentView>(token,`/api/enrollments/${data.id}/topic/approve`,'POST',{expectedRevision:data.revision});
   setData(updated);
   try{await refresh();toast.success(`Đã duyệt đề tài của ${data.name}.`);}catch{toast.warning(`Đã duyệt đề tài của ${data.name}. Chưa tải lại được danh sách.`);}
  }catch(err:any){toast.error(err.message||'Duyệt đề tài thất bại.');}
  finally{setApproving(false);}
 };
 const navigate=(direction:number)=>guard(()=>move(direction).catch(e=>toast.error(e.message||'Không chuyển được hồ sơ.')));
 const e=data,c=meta.classes.find(c=>c.id===e?.classId),v=e?.versions.find(v=>v.id===viewed),current=e?.versions.at(-1),role=e?roleFor(e):null;
 const historical=!!v&&v.id!==current?.id;
 const shown:ReturnType<typeof projectVersionResult>=e?projectVersionResult(e,viewed):{pair:{},total:null};
 const writable=meta.campaign.status==='active',inWindow=!!c&&(!c.settings.gradingOpenAt||Date.now()>=Date.parse(c.settings.gradingOpenAt))&&(!c.settings.gradingCloseAt||Date.now()<=Date.parse(c.settings.gradingCloseAt));
 const canGrade=!!e&&!!role&&writable&&inWindow&&!e.lockedAt&&v?.id===current?.id;
 return <div className="space-y-2.5">
  {stale&&<div role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Hồ sơ đã thay đổi. Bản nháp được giữ; cần tải lại trước khi chấm.<Button size="sm" onClick={()=>guard(()=>{discard();setReload(n=>n+1);})}>Tải lại hồ sơ</Button></div>}
  {!e||!v||!c?<>
   <div className="flex flex-wrap items-center justify-between gap-2"><Button size="sm" disabled={busy} onClick={()=>guard(close)}>← Bảng điểm</Button><div className="flex flex-wrap gap-2"><Button size="sm" disabled={!previous||busy||loading} onClick={()=>navigate(-1)}>Sinh viên trước</Button><Button size="sm" disabled={!next||busy||loading} onClick={()=>navigate(1)}>Sinh viên tiếp</Button></div></div>
   <p role="status">{loading?'Đang tải báo cáo và đánh giá…':'Không tải được hồ sơ được chọn.'}</p>
  </>:<>
   {/* Single unified compact top bar: back, student identity, version, prev/next */}
   <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 flex flex-wrap items-center justify-between gap-2">
    <div className="flex flex-wrap items-center gap-2 min-w-0">
     <Button size="sm" disabled={busy} onClick={()=>guard(close)}>← Bảng điểm</Button>
     <span aria-hidden="true" className="hidden sm:inline-block h-4 w-px bg-slate-200"/>
     <h2 className="font-semibold text-sm text-slate-900 truncate">{e.name}</h2>
     <span className="text-xs font-mono text-slate-500 shrink-0">{e.studentId}</span>
     <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold shrink-0">{c.code}</span>
    </div>
    <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
     <select id="grading-report-version" aria-label="Phiên bản báo cáo" className="border border-slate-200 rounded-lg px-2 py-1 text-xs font-semibold bg-white text-slate-800 outline-none focus:border-[#034ea1] max-w-full" value={viewed} onChange={ev=>guard(()=>setViewed(ev.target.value))}>{[...e.versions].reverse().map(ver=><option key={ver.id} value={ver.id}>Phiên bản {ver.number}{ver.id===current!.id?' · Hiện hành':''}</option>)}</select>
     <Button size="sm" disabled={!previous||busy||loading} onClick={()=>navigate(-1)}>Sinh viên trước</Button>
     <Button size="sm" disabled={!next||busy||loading} onClick={()=>navigate(1)}>Sinh viên tiếp</Button>
    </div>
   </div>

   <div role="tablist" aria-label="Nội dung chấm điểm" className="flex gap-2 lg:hidden">{[['report','Báo cáo'],['grade','Đánh giá']].map(([key,label])=><button key={key} role="tab" aria-selected={mobile===key} className={`rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-semibold ${mobile===key?'border-blue-200 bg-blue-50 text-[#034ea1]':'bg-white text-slate-600'}`} onClick={()=>setMobile(key as any)}>{label}</button>)}</div>

   <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_330px] xl:grid-cols-[minmax(0,1fr)_350px] items-start">
    <section aria-label="Báo cáo để chấm" className={`${mobile==='report'?'flex':'hidden lg:flex'} flex-col min-w-0 rounded-xl border border-slate-200 bg-white overflow-hidden h-[76dvh] min-h-[500px] lg:h-[calc(100dvh-148px)] lg:min-h-[620px]`}>
     {v.id!==current!.id&&<p className="shrink-0 text-xs font-medium text-amber-800 bg-amber-50 border-b border-amber-200 px-3 py-1.5">Đang xem bản cũ (chỉ dùng để tham khảo, không thể nhập điểm).</p>}
     {(mobile==='report'||desktop)&&<SubmissionBundleView token={token} enrollmentId={e.id} version={v} showDriveTabs fillHeight/>}
    </section>
    <section aria-label="Đánh giá" className={`${mobile==='grade'?'':'hidden lg:block'} min-w-0 space-y-3 lg:sticky lg:top-4`}>
     <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-1">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">Đề tài</p>
      <p className="text-xs sm:text-[13px] font-medium text-slate-800 leading-snug">{v.title||e.topic||'Chưa khai đề tài'}</p>
     </div>
     {e.topicPermissions?.canApprove&&<div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-2 text-xs text-amber-900"><p>Tên đề tài đang chờ GVHD chính duyệt.</p><Button size="sm" variant="primary" disabled={approving||busy} onClick={approveTopic} leadingIcon={<CheckCircle2 size={14}/>}>{approving?'Đang duyệt…':'Duyệt đề tài ngay'}</Button></div>}
     {e.topicPermissions?.requiresResubmission&&<p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5 leading-relaxed">Bài nộp hiện tại thuộc tên đề tài cũ. Sinh viên cần xác nhận nộp lại bài theo đề tài mới trước khi giảng viên chấm điểm lớn hơn 0.</p>}
     <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-3.5">
      {e.canSeeGrades?<div className="space-y-2"><div className="grid grid-cols-2 gap-2.5 rounded-lg bg-slate-50 border border-slate-100 px-3 py-2 text-xs"><p className="text-slate-500">GVHD — 60%<strong className="block text-base text-slate-900 mt-0.5">{shown.pair.advisor?.score?.toFixed(1)??'—'}</strong></p><p className="text-slate-500">GVNX — 40%<strong className="block text-base text-slate-900 mt-0.5">{shown.pair.reviewer?.score?.toFixed(1)??'—'}</strong></p></div><p className="text-xs text-slate-600">Tổng kết: <strong className="text-slate-900">{shown.total?.toFixed(1)??'Chưa đủ điểm'}</strong> · {historical?'Lịch sử đánh giá · Chỉ xem':gradeNames[e.gradeStatus]}</p></div>:<p className="text-xs text-slate-500 leading-relaxed">Giảng viên đồng hướng dẫn chỉ có quyền xem bài nộp, không xem hoặc nhập điểm đánh giá.</p>}
      {role?<form className="space-y-3 pt-3 border-t border-slate-100" onSubmit={ev=>{ev.preventDefault();save();}}>
       <h3 className="text-sm font-bold text-slate-900">Phần {role==='advisor'?'GVHD — 60%':'GVNX — 40%'}</h3>
       {!inWindow&&<p className="text-xs text-amber-800">Chưa đến hoặc đã hết hạn chấm điểm.</p>}{e.lockedAt&&<p className="text-xs text-amber-800">Điểm đã khóa.</p>}
       {!e.topicPermissions?.canGradeSubmitted&&<p className="text-xs text-amber-800 leading-relaxed">{c.settings.allowSubmitWithoutTopicApproval?'Sinh viên chưa có bộ bài nộp hợp lệ theo đề tài hiện tại. Trong trường hợp này, giảng viên chỉ có thể nhập điểm 0 kèm lý do cụ thể.':'Sinh viên chưa có bộ bài nộp hợp lệ theo đề tài đã được duyệt. Trong trường hợp này, giảng viên chỉ có thể nhập điểm 0 kèm lý do cụ thể.'}</p>}
       <fieldset disabled={!canGrade||busy||approving||loading||stale} className="space-y-3"><FormField label="Điểm (0–10)" required><input aria-label={`Điểm ${role==='advisor'?'GVHD':'GVNX'}`} className={academicInput} type="number" min="0" max={e.topicPermissions?.canGradeSubmitted?10:0} step="any" required value={historical?shown.pair[role]?.score??'':score} onChange={ev=>setScore(ev.target.value)}/></FormField><FormField label="Nhận xét / lý do"><textarea aria-label="Nhận xét chấm điểm" rows={5} className={academicInput} required={score!==''&&Number(score)===0} value={historical?shown.pair[role]?.comment??'':comment} onChange={ev=>setComment(ev.target.value)} placeholder="Nhập nhận xét chuyên môn về báo cáo, slide và sản phẩm..."/></FormField></fieldset>
       <div className="flex flex-wrap gap-2"><Button type="submit" variant="primary" disabled={!canGrade||!dirty||busy||approving||loading||stale}>{busy?'Đang lưu…':'Lưu điểm'}</Button><Button disabled={!canGrade||!next||busy||approving||loading||stale} onClick={async()=>{if(await save())proceed(()=>move(1).catch(e=>toast.error(e.message||'Không chuyển được hồ sơ.')));}}>Lưu & tiếp theo</Button><Button disabled={!dirty||busy} onClick={discard}>Hủy thay đổi</Button></div>
      </form>:actor.role==='admin'?<p className="text-xs text-slate-500 leading-relaxed pt-2 border-t border-slate-100">Quản trị viên chỉ theo dõi kết quả đánh giá; điểm số do giảng viên được phân công trực tiếp nhập theo đúng vai trò.</p>:null}
      {actor.role==='admin'&&writable&&<details className="pt-2 border-t border-slate-100"><summary className="cursor-pointer text-xs font-semibold text-[#034ea1]">Khóa điểm / Mở lại bài</summary><fieldset disabled={busy||dirty} className="space-y-3 mt-3"><form className="space-y-2" onSubmit={ev=>{ev.preventDefault();const f=new FormData(ev.currentTarget);run(async()=>{await academicApi(token,`/api/admin/enrollments/${e.id}/grade-lock`,'PUT',{expectedRevision:e.revision,locked:!e.lockedAt,reason:f.get('reason')});},e.lockedAt?'Đã mở khóa điểm.':'Đã khóa điểm.');}}><input required aria-label="Lý do khóa hoặc mở khóa" name="reason" placeholder="Lý do khóa / mở khóa điểm" className={academicInput}/><Button type="submit" size="sm">{e.lockedAt?'Mở khóa điểm':'Khóa điểm'}</Button></form><form className="space-y-2 border-t pt-3" onSubmit={ev=>{ev.preventDefault();const f=new FormData(ev.currentTarget);run(async()=>{await academicApi(token,`/api/admin/enrollments/${e.id}/submission/reopen`,'POST',{expectedRevision:e.revision,submissionUntil:new Date(String(f.get('until'))).toISOString(),reason:f.get('reason')});},'Đã mở lại bài nộp cho sinh viên.');}}><p className="text-xs text-amber-800">Thao tác mở lại sẽ tạo một phiên bản bài nộp mới và yêu cầu cả GVHD lẫn GVNX đánh giá lại.</p><FormField label="Hạn nộp lại"><input required name="until" aria-label="Hạn nộp lại" type="datetime-local" className={academicInput}/></FormField><input required name="reason" aria-label="Lý do mở lại bài" placeholder="Lý do mở lại" className={academicInput}/><Button type="submit" size="sm" disabled={!!e.lockedAt}>Mở lại bài</Button></form></fieldset>{dirty&&<p className="text-xs text-amber-700">Lưu hoặc hủy điểm đang sửa trước khi thao tác.</p>}</details>}
     </div>
    </section>
   </div>
  </>}
  {dialog}
 </div>;
}
