import {lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import {AlertCircle,CheckCircle2,ClipboardCheck,FileText,Lock,Pencil} from 'lucide-react';
import {Button,FormField,SortableTh,cycleSort,toast,type SortDirection,type SortState} from '../../shared/ui';
import {TOPIC_STATUS_NAMES} from '../../shared/academic';
import type {ProjectPatch} from '../../../server/academic/projectList';
import {CampaignToolbarActions,useCampaignLayout} from './CampaignLayoutContext';
import {academicApi,academicDownload} from './client';
import {academicInput} from './form';
import {type CampaignRecord,type CampaignRecordPage} from './campaignPresentation';
import {RecordBadge} from './CampaignRecords';
import {EnrollmentDialog} from './EnrollmentDialog';
import {useProjectNavigationGuard} from './useProjectNavigationGuard';
import {LecturerPicker} from './LecturerPicker';
import {HighlightedLecturerNames,LecturerRoleBadges,RoleFilterBar,lecturerRowAccentClass} from './LecturerRoleControls';
const PdfDialog=lazy(()=>import('./ProjectPdfDialog').then(m=>({default:m.ProjectPdfDialog})));
const AddStudent=lazy(()=>import('./ProjectStudentAdd').then(m=>({default:m.ProjectStudentAdd})));
const Reviewer=lazy(()=>import('./ReviewerPanel').then(m=>({default:m.ReviewerPanel})));
type Draft={base:CampaignRecord;patch:ProjectPatch;error?:string;errorField?:string};
export function ProjectStudentList({token,page,refresh,importAction}:{token:string;page:CampaignRecordPage|null;refresh:()=>Promise<void>;importAction:()=>void}){
  const {meta,actor,query,editQuery}=useCampaignLayout()!,campaign=meta.campaign,admin=actor.role==='admin',writable=campaign.status==='active';
  const [drafts,setDrafts]=useState<Record<string,Draft>>({}),[editing,setEditing]=useState<Set<string>>(new Set()),[busy,setBusy]=useState(false),[approvingTopicId,setApprovingTopicId]=useState<string | null>(null),[rowNotices,setRowNotices]=useState<Record<string,string>>({}),[savingRows,setSavingRows]=useState<string[]>([]),[selected,setSelected]=useState<string[]>([]),[pdf,setPdf]=useState<{id:string;tab:'pdf'|'slides'|'demo'}|null>(null),[deletion,setDeletion]=useState<any>(null),[reason,setReason]=useState(''),[job,setJob]=useState<any>(null),[adding,setAdding]=useState(false);
  const [reviewingAdvisorChange, setReviewingAdvisorChange] = useState<CampaignRecord | null>(null);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState('');

  const [showQueueDialog, setShowQueueDialog] = useState(false);
  const [queueItems, setQueueItems] = useState<CampaignRecord[]>([]);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueError, setQueueError] = useState('');
  const [selectedQueueIds, setSelectedQueueIds] = useState<string[]>([]);
  const [bulkReviewComment, setBulkReviewComment] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [queueSearch, setQueueSearch] = useState('');

  const pendingCount = Number(meta.stats?.advisorChangePending ?? page?.items.filter(e => e.advisorChangeRequest?.status === 'pending').length ?? 0);

  const loadQueue = async () => {
    setQueueLoading(true);
    setQueueError('');
    try {
      const res = await academicApi<CampaignRecordPage>(
        token,
        `/api/campaigns/${campaign.id}/enrollments?advisorChangeStatus=pending&__all=true`,
        'GET'
      );
      const items = res.items || [];
      setQueueItems(items);
      setSelectedQueueIds(items.map(item => item.id));
    } catch (err: any) {
      setQueueError(err.message || 'Không thể tải danh sách yêu cầu chờ duyệt.');
    } finally {
      setQueueLoading(false);
    }
  };

  const handleBulkReview = async (status: 'approved' | 'rejected', singleItem?: CampaignRecord) => {
    const ids = singleItem ? [singleItem.id] : selectedQueueIds;
    if (!ids.length) {
      toast.warning('Vui lòng chọn ít nhất một yêu cầu để thực hiện.');
      return;
    }
    if (status === 'rejected' && !bulkReviewComment.trim()) {
      if (!window.confirm('Bạn chưa nhập lý do từ chối. Bạn có chắc chắn muốn từ chối các yêu cầu đã chọn không?')) {
        return;
      }
    }
    setBulkBusy(true);
    setQueueError('');
    try {
      await academicApi(
        token,
        `/api/campaigns/${campaign.id}/advisor-change-requests/bulk-review`,
        'POST',
        {
          enrollmentIds: ids,
          status,
          reviewComment: bulkReviewComment.trim(),
        }
      );
      toast.success(
        status === 'approved'
          ? `Đã duyệt thành công ${ids.length} yêu cầu đổi GVHD.`
          : `Đã từ chối ${ids.length} yêu cầu đổi GVHD.`
      );
      await Promise.all([loadQueue(), refresh()]);
    } catch (err: any) {
      const msg = err.message || 'Có lỗi xảy ra khi xử lý duyệt yêu cầu.';
      setQueueError(msg);
      toast.error(msg);
    } finally {
      setBulkBusy(false);
    }
  };

  const filteredQueueItems = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    if (!q) return queueItems;
    return queueItems.filter(item => {
      const curLecturer = meta.lecturers.find(l => l.id === item.advisorChangeRequest?.currentLecturerId)?.name || '';
      const tgtLecturer = meta.lecturers.find(l => l.id === item.advisorChangeRequest?.targetLecturerId)?.name || '';
      return (
        item.name.toLowerCase().includes(q) ||
        item.studentId.toLowerCase().includes(q) ||
        item.classCode.toLowerCase().includes(q) ||
        curLecturer.toLowerCase().includes(q) ||
        tgtLecturer.toLowerCase().includes(q) ||
        (item.advisorChangeRequest?.reason || '').toLowerCase().includes(q)
      );
    });
  }, [queueItems, queueSearch, meta.lecturers]);
  const latest=useRef(drafts),saving=useRef(false);latest.current=drafts;const count=Object.keys(drafts).length;
  const mutate=(e:CampaignRecord,key:Exclude<keyof ProjectPatch,'enrollmentId'|'expectedRevision'>,value:any)=>{if(saving.current)return;setRowNotices(old=>{const next={...old};delete next[e.id];return next;});setDrafts(old=>({...old,[e.id]:{base:old[e.id]?.base||e,patch:{...(old[e.id]?.patch||{enrollmentId:e.id,expectedRevision:e.revision}),[key]:value}}}));};
  const discardRow=(id:string)=>{if(saving.current)return;setDrafts(old=>{const next={...old};delete next[id];latest.current=next;return next;});setRowNotices(old=>({...old,[id]:'Đã hủy thay đổi chưa lưu.'}));};
  const discard=()=>{if(saving.current)return;setDrafts({});latest.current={};setEditing(new Set());setRowNotices({});};
  const saveRows=async(enrollmentIds?:string[])=>{
    if(saving.current)return false;
    const entries=Object.values(latest.current).filter(d=>!enrollmentIds||enrollmentIds.includes(d.patch.enrollmentId));if(!entries.length)return true;saving.current=true;setSavingRows(entries.map(d=>d.patch.enrollmentId));setBusy(true);let saved=0,failed=0;const completed=new Set<string>();
    try{
      for(let start=0;start<entries.length;start+=25){
        const batch=entries.slice(start,start+25);const response=await academicApi<any>(token,`/api/campaigns/${campaign.id}/enrollments/bulk`,'PATCH',{rows:batch.map(d=>d.patch)});
        for(const result of response.results){if(result.ok){saved++;completed.add(result.enrollmentId);}else failed++;}
        setRowNotices(old=>({...old,...Object.fromEntries(response.results.filter(r=>r.ok).map(r=>[r.enrollmentId,'Đã lưu thay đổi.']))}));
        setDrafts(old=>{const next={...old};for(const result of response.results){if(result.ok)delete next[result.enrollmentId];else if(next[result.enrollmentId])next[result.enrollmentId]={...next[result.enrollmentId],error:result.error?.message||'Không lưu được dòng này.',errorField:result.error?.field};}latest.current=next;return next;});
      }
      const summary=`Đã lưu ${saved} sinh viên${failed?`; ${failed} dòng cần xử lý`:''}.`;
      try{
        await refresh();
        if(failed>0&&saved>0)toast.warning(summary);
        else if(failed>0)toast.error(summary);
        else toast.success(summary);
      }catch{
        toast.warning(`${summary} Chưa tải lại được danh sách; dùng Tải lại để cập nhật.`);
      }
      return failed===0;
    }catch(error:any){toast.error(error.message||'Lưu thay đổi thất bại.');setDrafts(old=>{const next={...old};for(const entry of entries)if(!completed.has(entry.patch.enrollmentId)&&next[entry.patch.enrollmentId])next[entry.patch.enrollmentId]={...next[entry.patch.enrollmentId],error:error.message};latest.current=next;return next;});return false;}finally{saving.current=false;setSavingRows([]);setBusy(false);}
  };
  const save=()=>saveRows();
  const {dialog}=useProjectNavigationGuard(count>0||saving.current,save,discard,undefined,saving.current);
  const toggle=(id:string,part:string)=>setEditing(old=>{const next=new Set(old),key=id+':'+part;next.has(key)?next.delete(key):next.add(key);return next;});
  const isEditing=(id:string,part:string)=>editing.has(id+':'+part);
  useEffect(()=>{const id=query.get('enrollmentId');if(!id)return;const panel=query.get('panel');if(panel==='reports')setPdf({id,tab:'pdf'});else if(panel==='assignments'||panel==='grades')setEditing(old=>new Set([...old,id+':'+panel]));document.getElementById('project-row-'+id)?.scrollIntoView({block:'center'});},[query.get('enrollmentId'),query.get('panel'),!!page]);
  useEffect(()=>{if(!job||job.status==='complete')return;const a=new AbortController();const timer=window.setInterval(()=>academicApi(token,`/api/campaigns/${campaign.id}/deletions/${job.jobId}`,'GET',undefined,a.signal).then(setJob).catch(e=>{if(e.name!=='AbortError')reportError(e);}),3000);return()=>{a.abort();clearInterval(timer);};},[job?.jobId,job?.status,token,campaign.id]);
  const removePreview=async()=>{setBusy(true);try{setDeletion(await academicApi(token,`/api/campaigns/${campaign.id}/deletions/preview`,'POST',{enrollmentIds:selected}));setReason('');}catch(e){reportError(e);}finally{setBusy(false);}};
  const selfLecturerId = !admin ? meta.lecturers.find(l => l.email.toLowerCase() === actor.email.toLowerCase())?.id : undefined;
  const exportFile=(dataset:string)=>{const filters=new URLSearchParams(query);for(const k of ['tab','view','page','enrollmentId','panel'])filters.delete(k);if(query.get('view')==='lecturer')filters.set('lecturerId',String(selfLecturerId??-1));academicDownload(token,`/api/campaigns/${campaign.id}/exports/${dataset}.xlsx?${filters}`,`danh-sach-${dataset}.xlsx`).catch(reportError);};
  const approveTopicNow=async(e:CampaignRecord)=>{
    if(saving.current||approvingTopicId)return;
    setApprovingTopicId(e.id);setBusy(true);
    setRowNotices(old=>{const next={...old};delete next[e.id];return next;});
    try{
      const updated=await academicApi<any>(token,`/api/enrollments/${e.id}/topic/approve`,'POST',{expectedRevision:e.revision});
      setDrafts(old=>{
        const cur=old[e.id];
        if(!cur)return old;
        const {topic:_dropped,...restPatch}=cur.patch;
        const hasOtherChanges=Object.keys(restPatch).some(k=>k!=='enrollmentId'&&k!=='expectedRevision');
        const next={...old};
        if(hasOtherChanges){
          next[e.id]={...cur,patch:{...restPatch,expectedRevision:updated?.revision??cur.patch.expectedRevision}};
        }else{
          delete next[e.id];
        }
        latest.current=next;
        return next;
      });
      setRowNotices(old=>({...old,[e.id]:'Đã duyệt đề tài.'}));
      try{await refresh();toast.success(`Đã duyệt đề tài của ${e.name}.`);}catch{toast.warning(`Đã duyệt đề tài của ${e.name}. Chưa tải lại được danh sách; dùng Tải lại để cập nhật.`);}
    }catch(error:any){
      reportError(error);
    }finally{
      setApprovingTopicId(null);setBusy(false);
    }
  };
  const start=(e:CampaignRecord,part:string)=>toggle(e.id,part);
  const reportError=(error:any)=>{toast.error(error?.message||'Thao tác thất bại.');};

  const handleReviewAdvisorChange = async (status: 'approved' | 'rejected') => {
    if (!reviewingAdvisorChange) return;
    if (status === 'rejected' && !reviewComment.trim()) {
      if (!window.confirm('Bạn chưa nhập lý do từ chối. Bạn có chắc chắn muốn từ chối yêu cầu này không?')) {
        return;
      }
    }
    setReviewBusy(true);
    setReviewError('');
    try {
      await academicApi(
        token,
        `/api/enrollments/${reviewingAdvisorChange.id}/advisor-change-request/review`,
        'POST',
        {
          status,
          reviewComment: reviewComment.trim(),
          expectedRevision: reviewingAdvisorChange.revision,
        }
      );
      const studentName = reviewingAdvisorChange.name;
      const targetName = meta.lecturers.find(l => l.id === reviewingAdvisorChange.advisorChangeRequest?.targetLecturerId)?.name || 'mới';
      setReviewingAdvisorChange(null);
      setReviewComment('');
      setReviewError('');
      toast.success(
        status === 'approved'
          ? `Đã duyệt đổi GVHD cho sinh viên ${studentName}. GVHD mới: ${targetName}.`
          : `Đã từ chối yêu cầu đổi GVHD của sinh viên ${studentName}.`
      );
      await refresh();
    } catch (err: any) {
      const msg = err.message || 'Không thể xử lý yêu cầu thay đổi GVHD.';
      setReviewError(msg);
      toast.error(msg);
    } finally {
      setReviewBusy(false);
    }
  };

  const rowActions=(e:CampaignRecord,part:'topic'|'assignments'|'review')=>{
    const draft=drafts[e.id],label=part==='topic'?'đề tài':part==='assignments'?'phân công':'yêu cầu sửa';
    return <div className="space-y-2" role="group" aria-label={`Thao tác ${label} ${e.studentId}`}>
      <div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="primary" aria-label={part==='topic'?undefined:`Lưu ${label} ${e.studentId}`} title="Lưu toàn bộ thay đổi của sinh viên này" disabled={!draft||busy} onClick={()=>saveRows([e.id])}>{savingRows.includes(e.id)?'Đang lưu…':'Lưu'}</Button>
        {draft&&<Button size="sm" aria-label={`Hủy thay đổi dòng ${e.studentId}`} title="Bỏ tất cả thay đổi chưa lưu của sinh viên này" disabled={busy} onClick={()=>discardRow(e.id)}>Hủy sửa</Button>}
        {isEditing(e.id,part)&&<button type="button" className="text-[#034ea1] underline disabled:opacity-50" disabled={busy} aria-label={`Đóng ${label} ${e.studentId}`} onClick={()=>toggle(e.id,part)}>{part==='topic'?'Đóng ô đề tài':part==='assignments'?'Đóng phân công':'Đóng'}</button>}</div>
      {draft?.error?<p role="alert" className="text-xs text-rose-700">Chưa lưu: {draft.error}</p>:draft?<p className="text-xs text-amber-700">Chưa lưu · Đóng ô vẫn giữ thay đổi.</p>:rowNotices[e.id]?<p role="status" className="text-xs text-emerald-700">{rowNotices[e.id]}</p>:null}
    </div>;
  };
  const assignmentFields=(e:CampaignRecord)=>{
    const values=drafts[e.id]?.patch.assignments||e.assignments;
    const update=(role:string,ids:number[])=>mutate(e,'assignments',[...values.filter(a=>a.role!==role),...ids.map(lecturerId=>({role,lecturerId}))]);
    return <fieldset disabled={busy||!page||!writable||!!e.submissionLockedAt||!!e.lockedAt} className="min-w-48 space-y-2">{(['primary','co','reviewer'] as const).map(role=><LecturerPicker key={role} label={role==='primary'?'GVHD chính':role==='co'?'Đồng hướng dẫn':'GVNX'} studentId={e.studentId} lecturers={meta.lecturers} value={values.filter(a=>a.role===role).map(a=>a.lecturerId)} multiple={role==='co'} disabled={busy||!page||!writable||!!e.submissionLockedAt||!!e.lockedAt} invalid={drafts[e.id]?.errorField==='assignments'} onChange={ids=>update(role,ids)}/>)}</fieldset>;
  };
  const sortKey=query.get('sort')||'';
  const sortState:SortState=sortKey?{key:sortKey,dir:query.get('dir')==='desc'?'desc':'asc'}:null;
  const handleSort=(key:string,defaultDir:SortDirection)=>{if(busy)return;const next=cycleSort(sortState,key,defaultDir);editQuery({sort:next?.key||'',dir:next?.dir||'',page:'',enrollmentId:'',panel:''});};
  return <section aria-label="Danh sách sinh viên" className="space-y-3">
    <CampaignToolbarActions>
      <Button size="sm" variant="primary" disabled={!count||busy} onClick={save}>Lưu thay đổi ({count})</Button><Button size="sm" disabled={!count||busy} onClick={discard}>Hủy thay đổi</Button>
      {admin&&<><Button size="sm" variant="primary" disabled={busy||!!count||campaign.pendingMigration||!['draft','active'].includes(campaign.status)} onClick={()=>setAdding(true)}>Thêm sinh viên</Button><Button size="sm" disabled={busy||!writable||!!count} onClick={importAction}>Import danh sách</Button><Button size="sm" disabled={busy||!writable||!!count||!selected.length} onClick={removePreview}>Xóa khỏi danh sách ({selected.length})</Button></>}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setShowQueueDialog(true);
          loadQueue();
        }}
        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
          pendingCount > 0
            ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300 shadow-2xs font-bold'
            : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
        }`}
        title="Mở danh sách duyệt tập trung yêu cầu đổi GVHD"
      >
        <span>⚡ Duyệt đổi GVHD</span>
        {pendingCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500 text-white">
            {pendingCount}
          </span>
        )}
      </button>
      <label className="text-xs text-slate-600">Xuất XLSX <select aria-label="Xuất XLSX" className="rounded-lg border bg-white p-2 text-xs" value="" onChange={e=>{if(e.target.value)exportFile(e.target.value);}}><option value="">Chọn danh sách</option>{[['student-list','Danh sách tổng hợp'],['students','Sinh viên'],['assignments','Phân công'],['reports','Báo cáo']].map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
    </CampaignToolbarActions>
    {admin&&<Suspense fallback={null}><Reviewer token={token} c={meta.classes.find(c=>c.id===query.get('classId'))||{...meta.classes[0],...campaign,code:'đang chọn'}} lecturers={meta.lecturers} quotas={meta.quotas} refresh={refresh} disabled={!!count||busy}/></Suspense>}
    {!admin&&(
      <RoleFilterBar
        summary={page?.roleSummary}
        myRole={query.get('myRole')||''}
        gradeStatus={query.get('gradeStatus')||''}
        disabled={busy}
        onSelectRole={role=>editQuery({myRole:role,page:'',enrollmentId:'',panel:''})}
        onToggleMyMissing={()=>editQuery({gradeStatus:query.get('gradeStatus')==='myMissing'?'':'myMissing',page:'',enrollmentId:'',panel:''})}
      />
    )}
    {job&&<div role="status" className="rounded-xl bg-amber-50 p-3 text-sm">{job.status==='complete'?'Đã xóa hoàn tất dữ liệu và tệp của lần học.':`Đã xóa khỏi danh sách và thu hồi quyền; còn ${job.pendingFiles} tệp đang xử lý.`}{job.status!=='complete'&&<Button size="sm" disabled={busy} onClick={async()=>{setBusy(true);try{setJob(await academicApi(token,`/api/campaigns/${campaign.id}/deletions/${job.jobId}/retry`,'POST'));}catch(error){reportError(error);}finally{setBusy(false);}}}>Thử lại xóa tệp</Button>}</div>}
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white"><div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="bg-slate-50 text-slate-500"><tr>{admin&&<th className="p-3"><input aria-label="Chọn sinh viên trên trang" type="checkbox" disabled={!page||busy} checked={!!page?.items.length&&page.items.every(e=>selected.includes(e.id))} onChange={event=>setSelected(event.target.checked?page!.items.map(e=>e.id):[])}/></th>}{([
      ['Sinh viên','student','asc'],
      ['Học phần/lớp','class','asc'],
      ['Đề tài','topic','asc'],
      ['GVHD/Đồng HD','advisor','asc'],
      ['GVNX','reviewer','asc'],
      ['Bài nộp','submission','desc'],
    ] as const).map(([label,key,defaultDir])=><SortableTh key={label} label={label} sortKey={key} defaultDir={defaultDir} sort={sortState} onSort={handleSort} className="whitespace-nowrap p-3 font-semibold"/>)}</tr></thead><tbody className="divide-y divide-slate-100">{page?.items.map(e=>{const draft=drafts[e.id],v=e.versions.at(-1)!,topic=draft?.patch.topic,effectiveRow={...e,assignments:(draft?.patch.assignments||e.assignments) as any};return <tr key={e.id} id={'project-row-'+e.id} className={draft?.error?'bg-rose-50':draft?'bg-amber-50/50':query.get('enrollmentId')===e.id?'bg-blue-50':''}>
      {admin&&<td className="p-3 align-top"><input aria-label={`Chọn ${e.studentId} ${e.classCode}`} type="checkbox" checked={selected.includes(e.id)} disabled={busy} onChange={event=>setSelected(old=>event.target.checked?[...old,e.id]:old.filter(id=>id!==e.id))}/></td>}
      <td className={`min-w-44 p-3 align-top ${lecturerRowAccentClass(e.myAssignment, !admin)}`}><strong>{e.name}</strong><p className="mt-1 text-slate-500">{e.studentId}</p><a className="text-slate-500 break-all" href={'mailto:'+e.email}>{e.email}</a>{!admin&&<LecturerRoleBadges roles={e.myAssignment}/>}{draft&&<p className="mt-2 text-amber-700">Chưa lưu</p>}{draft?.error&&!['topic','assignments','review'].some(part=>isEditing(e.id,part))&&<p role="alert" className="mt-2 text-rose-700">{draft.error}</p>}</td>
      <td className="min-w-24 p-3 align-top">{e.courseCode}<p className="text-slate-500 mt-1">{e.classCode}</p></td>
      <td className="min-w-64 max-w-sm p-3 align-top space-y-2">
        {isEditing(e.id,'topic')&&e.topicPermissions?.canEdit?(
          <fieldset disabled={busy} className="space-y-2">
            <textarea aria-invalid={draft?.errorField==='topic'} aria-label={`Đề tài ${e.studentId}`} className={academicInput} value={topic?.title??e.topic} maxLength={1500} onChange={ev=>mutate(e,'topic',{...topic,title:ev.target.value})}/>
            {admin&&!e.myAssignment.includes('primary')&&<input aria-label={`Lý do đề tài ${e.studentId}`} className={academicInput} placeholder="Lý do điều chỉnh" value={topic?.reason||''} onChange={ev=>mutate(e,'topic',{title:topic?.title??e.topic,...topic,reason:ev.target.value})}/>}
          </fieldset>
        ):(
          <p className="whitespace-pre-wrap break-words">{topic?.title??(e.topic||'Chưa khai đề tài')}</p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <RecordBadge tone={e.topicReview?.status==='approved'?'success':'warning'}>{TOPIC_STATUS_NAMES[e.topicReview?.status||'unregistered']}</RecordBadge>
          {e.topicReview?.source==='legacy'&&<span className="text-slate-500">Công nhận dữ liệu cũ</span>}
        </div>
        {isEditing(e.id,'topic')&&e.topicPermissions?.canEdit?(
          rowActions(e,'topic')
        ):(
          <>
            {(e.topicPermissions?.canApprove||e.topicPermissions?.canEdit)&&(
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {e.topicPermissions?.canApprove&&(
                  <Button size="sm" variant="primary" leadingIcon={<CheckCircle2 size={13}/>} disabled={busy} onClick={()=>approveTopicNow(e)}>
                    {approvingTopicId===e.id?'Đang duyệt…':'Duyệt đề tài'}
                  </Button>
                )}
                {e.topicPermissions?.canEdit&&(
                  <Button
                    size="sm"
                    variant="secondary"
                    leadingIcon={<Pencil size={12}/>}
                    disabled={busy}
                    title={e.myAssignment.includes('primary')?'Chỉnh sửa tên đề tài (lưu xong sẽ tự động duyệt)':undefined}
                    onClick={()=>start(e,'topic')}
                  >
                    Sửa đề tài
                  </Button>
                )}
              </div>
            )}
            {!draft&&rowNotices[e.id]&&<p role="status" className="text-xs text-emerald-700">{rowNotices[e.id]}</p>}
          </>
        )}
        {e.topicPermissions?.requiresResubmission&&<p className="text-amber-700">Cần nộp lại theo đề tài mới</p>}
        {e.topicSubmissionUntil&&<p className="text-slate-500">Nộp bổ sung đến {new Date(e.topicSubmissionUntil).toLocaleString('vi-VN')}</p>}
      </td>
      <td className="min-w-48 p-3 align-top space-y-2">{isEditing(e.id,'assignments')&&admin?assignmentFields(e):<><p><HighlightedLecturerNames enrollment={effectiveRow} lecturers={meta.lecturers} role="primary" selfLecturerId={selfLecturerId}/></p><p className="text-slate-500">Đồng HD: {(draft?.patch.assignments||e.assignments).some(a=>a.role==='co')?<HighlightedLecturerNames enrollment={effectiveRow} lecturers={meta.lecturers} role="co" selfLecturerId={selfLecturerId} emptyLabel="—"/>:'—'}</p></>}{e.advisorChangeRequest?.status==='pending'&&(
        <div className="pt-0.5">
          <button
            type="button"
            disabled={busy}
            onClick={()=>{setReviewingAdvisorChange(e);setReviewComment('');setReviewError('');}}
            className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 transition-colors cursor-pointer shadow-2xs"
            title="Nhấn để xem chi tiết và duyệt yêu cầu đổi GVHD"
          >
            <span>Xin đổi GVHD</span>
            <span className="text-[10px] text-[#034ea1] underline ml-0.5 font-normal">Duyệt ngay &rarr;</span>
          </button>
        </div>
      )}{admin&&writable&&!e.submissionLockedAt&&!e.lockedAt&&(isEditing(e.id,'assignments')?rowActions(e,'assignments'):<button type="button" className="text-[#034ea1] underline disabled:opacity-50" disabled={busy} aria-label={`Sửa phân công ${e.studentId}`} onClick={()=>start(e,'assignments')}>Sửa phân công</button>)}</td>
      <td className="min-w-32 p-3 align-top"><HighlightedLecturerNames enrollment={effectiveRow} lecturers={meta.lecturers} role="reviewer" selfLecturerId={selfLecturerId}/></td>
      {(() => {
        const myRole = e.myAssignment.includes('primary') ? 'advisor' : e.myAssignment.includes('reviewer') ? 'reviewer' : null;
        const canGradeRow = myRole !== null;
        const pair = e.canSeeGrades ? (e.evaluations?.[v.id] || {}) : {};
        const myScore = myRole ? pair[myRole]?.score : undefined;
        const hasMyGrade = myScore != null;
        const hasAnyGrade = e.canSeeGrades && (pair.advisor?.score != null || pair.reviewer?.score != null);
        const hasAnySubmission = Boolean(v.objectKey || v.slidesUrl || v.demoUrl);
        const showPartialBreakdown = v.state !== 'submitted' && hasAnySubmission;
        const initialTab = v.objectKey ? 'pdf' : v.slidesUrl ? 'slides' : v.demoUrl ? 'demo' : 'pdf';
        return (
          <td className="min-w-44 p-3 align-top space-y-1.5">
            <RecordBadge tone={e.needsRevision || e.topicPermissions?.requiresResubmission ? 'warning' : v.state === 'submitted' ? 'success' : 'neutral'}>
              {e.needsRevision || e.topicPermissions?.requiresResubmission ? 'Cần nộp lại' : v.state === 'submitted' ? 'Đã nộp' : 'Chưa nộp đủ'}
            </RecordBadge>
            {showPartialBreakdown && (
              <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                <span className={v.objectKey ? 'text-emerald-700 font-medium' : 'text-slate-400'}>PDF {v.objectKey ? '✓' : '—'}</span>
                <span aria-hidden="true">·</span>
                <span className={v.slidesUrl ? 'text-emerald-700 font-medium' : 'text-slate-400'}>Slide {v.slidesUrl ? '✓' : '—'}</span>
                <span aria-hidden="true">·</span>
                <span className={v.demoUrl ? 'text-emerald-700 font-medium' : 'text-slate-400'}>Video {v.demoUrl ? '✓' : '—'}</span>
              </div>
            )}
            {!canGradeRow && hasAnyGrade && (
              <p className="text-[11px] text-slate-600 tabular-nums">
                HD: <strong className="text-slate-800">{pair.advisor?.score != null ? pair.advisor.score.toFixed(1) : '—'}</strong>
                {' · '}
                NX: <strong className="text-slate-800">{pair.reviewer?.score != null ? pair.reviewer.score.toFixed(1) : '—'}</strong>
              </p>
            )}
            {(canGradeRow || hasAnySubmission) && (
              <div className="pt-0.5">
                {canGradeRow ? (
                  hasMyGrade ? (
                    <Button
                      size="sm"
                      variant="tinted-success"
                      leadingIcon={e.lockedAt ? <Lock size={13} /> : <CheckCircle2 size={13} />}
                      title={e.lockedAt ? 'Điểm đã khóa · Nhấn để xem lại bài nộp và điểm' : 'Bạn đã chấm điểm · Nhấn để xem lại hoặc chỉnh sửa'}
                      onClick={() => setPdf({ id: e.id, tab: initialTab })}
                    >
                      Đã chấm · {myScore.toFixed(1)}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="tinted"
                      leadingIcon={<ClipboardCheck size={13} />}
                      onClick={() => setPdf({ id: e.id, tab: initialTab })}
                    >
                      Chấm điểm
                    </Button>
                  )
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    leadingIcon={<FileText size={13} />}
                    onClick={() => setPdf({ id: e.id, tab: initialTab })}
                  >
                    Xem bài nộp
                  </Button>
                )}
              </div>
            )}
            {writable && !e.lockedAt && (admin || e.myAssignment.some(r => r !== 'co')) && (
              <details open={isEditing(e.id, 'review')} className="pt-0.5">
                <summary className="cursor-pointer text-[#034ea1] hover:underline" onClick={ev => { ev.preventDefault(); if (!busy) toggle(e.id, 'review'); }}>Yêu cầu sửa bài</summary>
                <fieldset disabled={busy} className="mt-2 space-y-2">
                  <label className="flex gap-1 my-2"><input type="checkbox" checked={draft?.patch.review?.needsRevision ?? e.needsRevision} onChange={ev => mutate(e, 'review', { needsRevision: ev.target.checked, comment: draft?.patch.review?.comment ?? e.reviewComment })} />Cần sửa</label>
                  <textarea className={academicInput} aria-invalid={draft?.errorField === 'review'} placeholder="Nội dung cần sửa và hướng dẫn cho sinh viên…" rows={3} aria-label={`Yêu cầu sửa ${e.studentId}`} value={draft?.patch.review?.comment ?? e.reviewComment} onChange={ev => mutate(e, 'review', { needsRevision: draft?.patch.review?.needsRevision ?? e.needsRevision, comment: ev.target.value })} />
                </fieldset>
                {rowActions(e, 'review')}
              </details>
            )}
          </td>
        );
      })()}
    </tr>;})}</tbody></table></div>{!page?<p role="status" className="p-8 text-center text-sm text-slate-500">Đang tải danh sách…</p>:!page.items.length?<p className="p-8 text-center text-slate-500">Không có sinh viên trong bộ lọc.</p>:null}<div className="border-t p-3 flex flex-wrap justify-between gap-2 text-xs text-slate-500"><span>{page?`${page.total} lần học · ${page.studentCount} sinh viên`:'Đang tải…'}</span><div className="flex items-center gap-2"><Button size="sm" disabled={!page||page.page<=1||busy} onClick={()=>editQuery({page:String(page!.page-1),enrollmentId:'',panel:''})}>Trước</Button><span>{page?.page||1}/{page?.totalPages||1}</span><Button size="sm" disabled={!page||page.page>=page.totalPages||busy} onClick={()=>editQuery({page:String(page!.page+1),enrollmentId:'',panel:''})}>Sau</Button></div></div></div>
    {adding&&<Suspense fallback={<p role="status">Đang mở form…</p>}><AddStudent token={token} close={()=>setAdding(false)} onAdded={async()=>{setAdding(false);await refresh();toast.success('Đã thêm sinh viên vào lớp.');}}/></Suspense>}
    {pdf && (() => {
      const pdfIndex = page ? page.items.findIndex(item => item.id === pdf.id) : -1;
      const pdfHasPrev = !!page && (pdfIndex > 0 || (pdfIndex === 0 && page.page > 1));
      const pdfHasNext = !!page && pdfIndex >= 0 && (pdfIndex < page.items.length - 1 || page.page < page.totalPages);
      const pdfPosition = page && pdfIndex >= 0 ? `${(page.page - 1) * page.limit + pdfIndex + 1}/${page.total}` : undefined;
      const initialTabFor = (rec: CampaignRecord): 'pdf' | 'slides' | 'demo' => {
        const ver = rec.versions.at(-1);
        return ver?.objectKey ? 'pdf' : ver?.slidesUrl ? 'slides' : ver?.demoUrl ? 'demo' : 'pdf';
      };
      const movePdf = async (direction: -1 | 1) => {
        if (!page) return;
        const idx = page.items.findIndex(item => item.id === pdf.id);
        if (idx < 0) return;
        const sibling = page.items[idx + direction];
        if (sibling) {
          setPdf({ id: sibling.id, tab: initialTabFor(sibling) });
          return;
        }
        const targetPage = page.page + direction;
        if (targetPage < 1 || targetPage > page.totalPages) return;
        const filters = new URLSearchParams(query);
        for (const k of ['tab', 'view', 'enrollmentId', 'panel']) filters.delete(k);
        filters.set('page', String(targetPage));
        filters.set('projection', 'student-list');
        if (query.get('view') === 'lecturer') {
          filters.set('lecturerId', String(meta.lecturers.find(l => l.email.toLowerCase() === actor.email.toLowerCase())?.id || -1));
        }
        const rows = await academicApi<CampaignRecordPage>(
          token,
          `/api/campaigns/${campaign.id}/enrollments?${filters}`,
          'GET',
          undefined,
          undefined,
          { scope: `${actor.id}:${actor.role}:${campaign.id}` },
        );
        const targetRow = direction > 0 ? rows.items[0] : rows.items.at(-1);
        if (targetRow) {
          editQuery({ page: String(targetPage), enrollmentId: '', panel: '' });
          setPdf({ id: targetRow.id, tab: initialTabFor(targetRow) });
        }
      };
      return (
        <Suspense fallback={<p role="status">Đang mở báo cáo…</p>}>
          <PdfDialog
            token={token}
            id={pdf.id}
            initialTab={pdf.tab}
            hasPrev={pdfHasPrev}
            hasNext={pdfHasNext}
            positionLabel={pdfPosition}
            onMove={movePdf}
            refresh={refresh}
            close={() => {
              setPdf(null);
              if (query.get('panel') === 'reports') editQuery({ enrollmentId: '', panel: '' });
            }}
          />
        </Suspense>
      );
    })()}
    {deletion&&<EnrollmentDialog busy={busy} title="Xóa khỏi danh sách" close={()=>{if(!busy)setDeletion(null);}}><form className="space-y-4" onSubmit={async event=>{event.preventDefault();setBusy(true);try{const result=await academicApi(token,`/api/campaigns/${campaign.id}/deletions/${deletion.id}/apply`,'POST',{reason});setJob(result);setDeletion(null);setSelected([]);await refresh();}catch(e){reportError(e);}finally{setBusy(false);}}}><p className="text-sm text-rose-700">Xóa hẳn lần học, đề tài, phân công, điểm, bài nộp và chat riêng. Giữ tài khoản, các lần học khác và chat nhóm.</p><div className="max-h-80 overflow-auto"><table className="text-xs w-full"><thead><tr>{['Sinh viên','Lớp','Phiên bản','Điểm','Tệp','Chat riêng'].map(x=><th key={x} className="p-2 text-left">{x}</th>)}</tr></thead><tbody>{deletion.rows.map(r=><tr key={r.enrollmentId}><td className="p-2">{r.studentId} · {r.name}</td><td>{r.classCode}</td><td>{r.versions}</td><td>{r.evaluations}</td><td>{r.files}</td><td>{r.privateMessages}</td></tr>)}</tbody></table></div><FormField label="Lý do xóa" required><textarea className={academicInput} value={reason} onChange={ev=>setReason(ev.target.value)} required/></FormField><div className="flex gap-2"><Button disabled={busy} onClick={()=>setDeletion(null)}>Hủy</Button><Button type="submit" variant="danger" disabled={busy}>Xác nhận xóa vĩnh viễn</Button></div></form></EnrollmentDialog>}
    {reviewingAdvisorChange && (() => {
      const e = reviewingAdvisorChange;
      const req = e.advisorChangeRequest;
      const currentLecturer = meta.lecturers.find(l => l.id === req?.currentLecturerId);
      const targetLecturer = meta.lecturers.find(l => l.id === req?.targetLecturerId);
      return (
        <EnrollmentDialog
          busy={reviewBusy}
          title="Duyệt yêu cầu thay đổi Giảng viên hướng dẫn"
          close={() => {
            if (!reviewBusy) {
              setReviewingAdvisorChange(null);
              setReviewComment('');
              setReviewError('');
            }
          }}
        >
          <div className="space-y-4 text-xs">
            {reviewError && (
              <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium flex items-center gap-2">
                <AlertCircle size={16} className="text-rose-600 shrink-0" />
                <span>{reviewError}</span>
              </div>
            )}

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm text-slate-900">{e.name}</span>
                <span className="font-mono text-slate-500 font-semibold">{e.studentId}</span>
              </div>
              <div className="text-slate-600">
                <span>Học phần: <strong>{e.courseCode}</strong></span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span>Lớp: <strong>{e.classCode}</strong></span>
                {e.email && (
                  <>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span className="font-mono text-slate-500">{e.email}</span>
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3 rounded-xl border border-slate-200 bg-white">
                <span className="text-slate-500 block text-[11px] mb-1">Giảng viên hướng dẫn hiện tại:</span>
                <strong className="text-slate-900 text-sm block">{currentLecturer?.name || 'Chưa phân công'}</strong>
                <span className="text-slate-500 text-[11px] block">{currentLecturer?.work_unit || currentLecturer?.email}</span>
              </div>
              <div className="p-3 rounded-xl border border-blue-200 bg-blue-50/50">
                <span className="text-[#034ea1] block text-[11px] font-semibold mb-1">Giảng viên mới đề xuất chuyển sang:</span>
                <strong className="text-slate-900 text-sm block">{targetLecturer?.name || 'Chưa rõ'}</strong>
                <span className="text-slate-600 text-[11px] block">{targetLecturer?.work_unit || targetLecturer?.email}</span>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200">
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-amber-900">Lý do từ sinh viên:</span>
                {req?.createdAt && (
                  <span className="text-[11px] text-amber-700">
                    Gửi lúc: {new Date(req.createdAt).toLocaleString('vi-VN')}
                  </span>
                )}
              </div>
              <p className="italic text-slate-800 whitespace-pre-wrap break-words leading-relaxed">{req?.reason || '(Không có lý do)'}</p>
            </div>

            <FormField
              label="Ý kiến / Phản hồi của người duyệt (tùy chọn khi duyệt, nên có khi từ chối)"
            >
              <textarea
                className={academicInput}
                rows={3}
                placeholder="Nhập ý kiến phản hồi gửi cho sinh viên và các giảng viên liên quan..."
                value={reviewComment}
                onChange={ev => setReviewComment(ev.target.value)}
                disabled={reviewBusy}
              />
            </FormField>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
              <Button
                size="sm"
                variant="secondary"
                disabled={reviewBusy}
                onClick={() => {
                  setReviewingAdvisorChange(null);
                  setReviewComment('');
                  setReviewError('');
                }}
              >
                Đóng
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="danger"
                  disabled={reviewBusy}
                  onClick={() => handleReviewAdvisorChange('rejected')}
                >
                  {reviewBusy ? 'Đang xử lý...' : 'Từ chối yêu cầu'}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={reviewBusy}
                  onClick={() => handleReviewAdvisorChange('approved')}
                >
                  {reviewBusy ? 'Đang xử lý...' : '✓ Đồng ý đổi GVHD'}
                </Button>
              </div>
            </div>
          </div>
        </EnrollmentDialog>
      );
    })()}
    {showQueueDialog && (
      <EnrollmentDialog
        busy={bulkBusy}
        title="Duyệt tập trung yêu cầu thay đổi Giảng viên hướng dẫn"
        close={() => {
          if (!bulkBusy) {
            setShowQueueDialog(false);
            setBulkReviewComment('');
            setQueueError('');
          }
        }}
      >
        <div className="space-y-4 text-xs">
          {queueError && (
            <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-medium flex items-center gap-2">
              <AlertCircle size={16} className="text-rose-600 shrink-0" />
              <span>{queueError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 border border-slate-200 rounded-xl">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-800">
                Tổng số đơn chờ duyệt: <strong className="text-amber-800">{queueItems.length}</strong>
              </span>
              {selectedQueueIds.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-blue-100 text-[#034ea1] font-medium text-[11px]">
                  Đã chọn: {selectedQueueIds.length}/{queueItems.length}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Tìm MSSV, tên SV, giảng viên..."
                className="w-56 sm:w-64 px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white"
                value={queueSearch}
                onChange={e => setQueueSearch(e.target.value)}
              />
              <Button size="sm" variant="secondary" disabled={queueLoading || bulkBusy} onClick={loadQueue}>
                {queueLoading ? 'Đang tải...' : 'Làm mới'}
              </Button>
            </div>
          </div>

          {queueLoading ? (
            <p className="p-8 text-center text-slate-500">Đang tải danh sách yêu cầu chờ duyệt...</p>
          ) : filteredQueueItems.length === 0 ? (
            <div className="p-8 text-center bg-slate-50 border border-dashed border-slate-200 rounded-xl text-slate-500">
              {queueItems.length === 0
                ? 'Hiện tại không có yêu cầu thay đổi GVHD nào đang chờ duyệt trong học kỳ này.'
                : 'Không có yêu cầu nào khớp với tìm kiếm.'}
            </div>
          ) : (
            <div className="max-h-[52vh] overflow-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 sticky top-0 z-10 border-b border-slate-200">
                  <tr>
                    <th className="p-2.5 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={filteredQueueItems.length > 0 && filteredQueueItems.every(i => selectedQueueIds.includes(i.id))}
                        onChange={e => {
                          if (e.target.checked) {
                            const newIds = new Set([...selectedQueueIds, ...filteredQueueItems.map(i => i.id)]);
                            setSelectedQueueIds(Array.from(newIds));
                          } else {
                            const toRemove = new Set(filteredQueueItems.map(i => i.id));
                            setSelectedQueueIds(selectedQueueIds.filter(id => !toRemove.has(id)));
                          }
                        }}
                      />
                    </th>
                    <th className="p-2.5 font-semibold">Sinh viên</th>
                    <th className="p-2.5 font-semibold">GVHD hiện tại &rarr; GVHD mới</th>
                    <th className="p-2.5 font-semibold">Lý do & Ngày gửi</th>
                    <th className="p-2.5 font-semibold text-right">Xử lý nhanh</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredQueueItems.map(item => {
                    const req = item.advisorChangeRequest;
                    const curLecturer = meta.lecturers.find(l => l.id === req?.currentLecturerId);
                    const tgtLecturer = meta.lecturers.find(l => l.id === req?.targetLecturerId);
                    const isChecked = selectedQueueIds.includes(item.id);
                    return (
                      <tr key={item.id} className={isChecked ? 'bg-blue-50/40' : 'hover:bg-slate-50'}>
                        <td className="p-2.5 text-center align-top">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={e => {
                              setSelectedQueueIds(
                                e.target.checked
                                  ? [...selectedQueueIds, item.id]
                                  : selectedQueueIds.filter(id => id !== item.id)
                              );
                            }}
                          />
                        </td>
                        <td className="p-2.5 align-top min-w-36">
                          <div className="font-semibold text-slate-900">{item.name}</div>
                          <div className="text-slate-500 font-mono text-[11px]">{item.studentId}</div>
                          <div className="text-slate-400 text-[11px]">{item.classCode}</div>
                        </td>
                        <td className="p-2.5 align-top min-w-48">
                          <div className="text-slate-700">
                            <span className="text-slate-400">Từ: </span>
                            <span className="font-medium">{curLecturer?.name || 'Chưa phân công'}</span>
                          </div>
                          <div className="text-[#034ea1] font-semibold mt-0.5">
                            <span className="text-slate-400 font-normal">Sang: </span>
                            {tgtLecturer?.name || 'Chưa rõ'}
                          </div>
                          {tgtLecturer?.work_unit && (
                            <div className="text-slate-400 text-[10px]">{tgtLecturer.work_unit}</div>
                          )}
                        </td>
                        <td className="p-2.5 align-top min-w-[280px] max-w-2xl">
                          <div className="text-slate-800 italic whitespace-pre-wrap break-words leading-relaxed bg-amber-50/60 px-2.5 py-2 rounded-lg border border-amber-200/70 text-xs">
                            {req?.reason || '(Không có lý do)'}
                          </div>
                          {req?.createdAt && (
                            <div className="text-[10px] text-slate-400 mt-1">
                              {new Date(req.createdAt).toLocaleString('vi-VN')}
                            </div>
                          )}
                        </td>
                        <td className="p-2.5 align-top text-right space-x-1 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={bulkBusy}
                            onClick={() => handleBulkReview('approved', item)}
                            className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-[11px] transition-colors"
                            title="Duyệt đơn này"
                          >
                            ✓ Duyệt
                          </button>
                          <button
                            type="button"
                            disabled={bulkBusy}
                            onClick={() => handleBulkReview('rejected', item)}
                            className="px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-medium text-[11px] transition-colors"
                            title="Từ chối đơn này"
                          >
                            ✕ Từ chối
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {queueItems.length > 0 && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
              <FormField label="Ý kiến / Lý do phản hồi chung (áp dụng cho các đơn được chọn)">
                <textarea
                  className={academicInput}
                  rows={2}
                  placeholder="Ghi chú phản hồi gửi cho sinh viên và các giảng viên liên quan (tùy chọn khi duyệt, nên có khi từ chối)..."
                  value={bulkReviewComment}
                  onChange={e => setBulkReviewComment(e.target.value)}
                  disabled={bulkBusy}
                />
              </FormField>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                <span className="text-xs text-slate-500">
                  Thao tác hàng loạt trên <strong>{selectedQueueIds.length}</strong> đơn đã chọn
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={bulkBusy || selectedQueueIds.length === 0}
                    onClick={() => handleBulkReview('rejected')}
                  >
                    {bulkBusy ? 'Đang xử lý...' : `✕ Từ chối (${selectedQueueIds.length})`}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={bulkBusy || selectedQueueIds.length === 0}
                    onClick={() => handleBulkReview('approved')}
                  >
                    {bulkBusy ? 'Đang xử lý...' : `✓ Duyệt các đơn đã chọn (${selectedQueueIds.length})`}
                  </Button>
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <Button
              size="sm"
              variant="secondary"
              disabled={bulkBusy}
              onClick={() => {
                setShowQueueDialog(false);
                setBulkReviewComment('');
                setQueueError('');
              }}
            >
              Đóng
            </Button>
          </div>
        </div>
      </EnrollmentDialog>
    )}
    {dialog}
  </section>;
}
