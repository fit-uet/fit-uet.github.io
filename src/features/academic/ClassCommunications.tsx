import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Bell, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Clock, Download, Eye, MessageCircle, Paperclip, RefreshCw, Save, Search, Send, SlidersHorizontal, Trash2, Users, X } from 'lucide-react';
import { API_BASE } from '../../shared';
import {
  DEFAULT_AUTO_NOTIFICATIONS,
  type AcademicClassSummary,
  type AutoNotificationKey,
  type AutoNotificationMode,
  type AutoNotificationSettings as AutoNotificationConfig,
  type CampaignSummary,
  type EnrollmentView,
  type LecturerInfo,
} from '../../shared/academic';
import { Button, FormField, toast } from '../../shared/ui';
import { academicApi, academicDownload } from './client';
import { academicInput } from './form';

type ClassData = { class: AcademicClassSummary; enrollments: EnrollmentView[]; lecturers: LecturerInfo[] };
export function ClassChat({ token, user, data }: { token: string; user: any; data: ClassData }) {
  const [selected, setSelected] = useState('');
  const [messages, setMessages] = useState<any[]>([]);
  const [draft, setDraft] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [attachmentPreviewUrls, setAttachmentPreviewUrls] = useState<Record<string, string>>({});
  const [previewLoadingIds, setPreviewLoadingIds] = useState<Record<string, boolean>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const ownLecturer = data.lecturers.find(l => l.email.toLowerCase() === user.email.toLowerCase());
  const isStudent = user.role === 'student';
  const threads: {
    id: string;
    label: string;
    title: string;
    subtitle: string;
    lecturerId: number;
    classId: string;
    enrollmentId?: string;
    isGroup: boolean;
  }[] = [];

  for (const e of data.enrollments) {
    for (const a of e.assignments.filter(a => a.role !== 'reviewer' && (isStudent || a.lecturerId === ownLecturer?.id))) {
      const l = data.lecturers.find(l => l.id === a.lecturerId);
      if (!l) continue;
      threads.push({
        id: `${e.id}:${l.id}`,
        label: `${e.name} ↔ ${l.name}`,
        title: isStudent ? l.name : e.name,
        subtitle: isStudent
          ? (a.role === 'primary' ? 'GVHD chính' : 'Đồng hướng dẫn')
          : [e.studentId, e.className, data.class.code].filter(Boolean).join(' · '),
        lecturerId: l.id,
        classId: e.classId,
        enrollmentId: e.id,
        isGroup: false,
      });

      if (!threads.some(t => t.id === `group:${l.id}`)) {
        const studentCount = data.enrollments.filter(item =>
          item.assignments.some(assign => assign.lecturerId === l.id && assign.role !== 'reviewer')
        ).length;
        threads.push({
          id: `group:${l.id}`,
          label: `Nhóm ${data.class.code} · ${l.name}`,
          title: isStudent ? `Nhóm của ${l.name}` : 'Nhóm sinh viên hướng dẫn',
          subtitle: isStudent
            ? 'Trao đổi chung với giảng viên và các sinh viên cùng GVHD'
            : `${studentCount} sinh viên`,
          lecturerId: l.id,
          classId: e.classId,
          isGroup: true,
        });
      }
    }
  }

  const target = threads.find(t => t.id === selected) || threads[0];

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!target) return;
    try {
      const res = await academicApi(token, `/api/classes/${target.classId}/chat?lecturerId=${target.lecturerId}${target.enrollmentId ? `&enrollmentId=${target.enrollmentId}` : ''}`, 'GET', undefined, signal);
      setMessages(res);
      setError('');
    } catch (err: any) {
      if (err.name !== 'AbortError') setError(err.message);
    }
  }, [token, data.class.id, target?.id]);

  useEffect(() => {
    const abort = new AbortController();
    setMessages([]);
    load(abort.signal);
    let lastPollTime = Date.now();
    const visible = (e?: Event) => {
      if (e?.type === 'visibilitychange') {
        if (document.visibilityState !== 'visible') return;
        const now = Date.now();
        if (now - lastPollTime < 15_000) return;
        lastPollTime = now;
      }
      if (document.visibilityState === 'visible') load(abort.signal);
    };
    const timer = window.setInterval(visible, 30_000);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('api-force-refresh', visible);
    return () => {
      abort.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('api-force-refresh', visible);
    };
  }, [load]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    return () => {
      Object.values(attachmentPreviewUrls).forEach(u => URL.revokeObjectURL(u));
    };
  }, [attachmentPreviewUrls]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const writable = data.class.status === 'active';

  const formatChatBytes = (bytes: number) => {
    if (!bytes) return '';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const isImageAttachment = (m: any) => {
    const name = String(m.attachment_name || '').toLowerCase();
    return /\.(jpe?g|png|gif|webp|svg)$/i.test(name);
  };

  const canPreviewAttachment = (m: any) => {
    const name = String(m.attachment_name || '').toLowerCase();
    return isImageAttachment(m) || name.endsWith('.pdf');
  };

  const toggleAttachmentPreview = async (m: any) => {
    if (attachmentPreviewUrls[m.id]) {
      URL.revokeObjectURL(attachmentPreviewUrls[m.id]);
      setAttachmentPreviewUrls(prev => {
        const next = { ...prev };
        delete next[m.id];
        return next;
      });
      return;
    }
    setPreviewLoadingIds(prev => ({ ...prev, [m.id]: true }));
    try {
      const res = await fetch(`${API_BASE}/api/classes/${m.class_id || target.classId}/chat/${m.id}/attachment`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error('Không tải được bản xem trước.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setAttachmentPreviewUrls(prev => ({ ...prev, [m.id]: url }));
    } catch (err: any) {
      alert(err?.message || 'Không tải được bản xem trước.');
    } finally {
      setPreviewLoadingIds(prev => ({ ...prev, [m.id]: false }));
    }
  };

  const downloadAttachment = (m: any) => {
    academicDownload(
      token,
      `/api/classes/${m.class_id || target.classId}/chat/${m.id}/attachment`,
      m.attachment_name || 'attachment'
    );
  };

  const retractMessage = async (m: any) => {
    if (!confirm('Thu hồi tin nhắn này? Tin nhắn và file đính kèm (nếu có) sẽ bị xóa khỏi hệ thống.')) return;
    run(async () => {
      await academicApi(token, `/api/classes/${m.class_id || target.classId}/chat/${m.id}`, 'DELETE');
      if (attachmentPreviewUrls[m.id]) {
        URL.revokeObjectURL(attachmentPreviewUrls[m.id]);
        setAttachmentPreviewUrls(prev => {
          const next = { ...prev };
          delete next[m.id];
          return next;
        });
      }
    });
  };

  const sendMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!target || busy || sending) return;
    const bodyText = draft.trim();
    if (!bodyText && !selectedFile) return;
    if (selectedFile && selectedFile.size > 10 * 1024 * 1024) {
      alert('File vượt quá 10 MB. Vui lòng nén hoặc chọn file nhỏ hơn.');
      return;
    }
    setSending(true);
    try {
      const f = new FormData();
      if (bodyText) f.set('body', bodyText);
      if (selectedFile) f.set('file', selectedFile);
      f.set('lecturerId', String(target.lecturerId));
      if (target.enrollmentId) f.set('enrollmentId', target.enrollmentId);

      await academicApi(token, `/api/classes/${target.classId}/chat`, 'POST', f);
      setDraft('');
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      await load();
    } catch (err: any) {
      alert(err?.message || 'Gửi tin nhắn thất bại.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      {error && (
        <div role="alert" className="rounded-xl border border-red-200/80 bg-[#fee2e2] p-4 text-xs font-medium text-[#d70015]">
          {error}
        </div>
      )}

      {!threads.length ? (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-8 text-center text-slate-500 text-sm">
          Chưa có cuộc trò chuyện nào.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-4 min-h-[620px]">
          {/* Left Thread List */}
          <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 bg-[#f8fafc]">
              <div className="font-bold text-slate-900 text-sm">Cuộc trò chuyện</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{threads.length} hội thoại</div>
            </div>
            <div className="divide-y divide-slate-100 max-h-[560px] overflow-y-auto flex-1">
              {threads.map(thread => {
                const active = thread.id === target?.id;
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => setSelected(thread.id)}
                    className={`w-full text-left p-4 transition-all cursor-pointer ${
                      active ? 'bg-[#e8f1fb] text-[#034ea1]' : 'hover:bg-[#f8fafc] text-slate-800'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div className={`mt-0.5 w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        active ? 'bg-[#034ea1] text-white shadow-xs' : 'bg-slate-100 text-slate-500'
                      }`}>
                        {thread.isGroup ? <Users size={16} /> : <MessageCircle size={16} />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className={`font-semibold text-xs truncate ${active ? 'text-[#034ea1]' : 'text-slate-900'}`}>
                          {thread.title}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                          {thread.subtitle || '-'}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Chat Window */}
          <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden flex flex-col min-h-[620px]">
            {target ? (
              <>
                <div className="px-5 py-3.5 border-b border-slate-100 bg-[#f8fafc]">
                  <div className="font-bold text-slate-900 text-sm">{target.title}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{target.subtitle || '-'}</div>
                </div>

                {/* Mobile selector */}
                <div className="lg:hidden p-3 border-b border-slate-100 bg-slate-50/50">
                  <select
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 text-xs bg-white text-slate-800"
                    value={target.id}
                    onChange={e => setSelected(e.target.value)}
                  >
                    {threads.map(t => (
                      <option key={t.id} value={t.id}>
                        {t.title} ({t.subtitle})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex-1 p-5 overflow-y-auto bg-[#f8fafc]/30 space-y-3 max-h-[460px]">
                  {messages.length === 0 ? (
                    <div className="text-xs text-slate-400 text-center py-12 font-medium">
                      Chưa có tin nhắn. Bạn có thể bắt đầu trao đổi ở ô bên dưới.
                    </div>
                  ) : (
                    messages.map(m => {
                      const mine = Number(m.sender_id) === Number(user.id);
                      return (
                        <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[78%] rounded-2xl px-4 py-3 shadow-xs ${
                            mine
                              ? 'bg-[#034ea1] text-white'
                              : 'bg-white border border-black/[0.06] text-slate-800'
                          }`}>
                            <div className={`text-[10px] font-semibold mb-1 ${mine ? 'text-white/80' : 'text-slate-400'}`}>
                              {mine ? 'Bạn' : m.sender_name}
                            </div>
                            <div className="text-xs whitespace-pre-wrap leading-relaxed">
                              {m.retracted_at ? 'Tin nhắn đã được thu hồi.' : m.body}
                            </div>

                            {m.attachment_name && !m.retracted_at && (
                              <div className="mt-2.5 space-y-2">
                                <div className={`flex max-w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold ${
                                  mine
                                    ? 'border-white/20 bg-white/10 text-white'
                                    : 'border-black/[0.08] bg-[#f8fafc] text-slate-700'
                                }`}>
                                  <Paperclip size={14} className="shrink-0" />
                                  <span className="min-w-0 flex-1">
                                    <span className="block truncate">{m.attachment_name}</span>
                                    <span className={`block text-[10px] font-medium ${mine ? 'text-white/70' : 'text-slate-400'}`}>
                                      {formatChatBytes(Number(m.attachment_size || 0))}
                                    </span>
                                  </span>
                                  {canPreviewAttachment(m) && (
                                    <button
                                      type="button"
                                      onClick={() => toggleAttachmentPreview(m)}
                                      disabled={!!previewLoadingIds[m.id]}
                                      className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold ${
                                        mine ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-white hover:bg-slate-100 text-slate-700 border border-black/[0.08]'
                                      } disabled:opacity-60 cursor-pointer`}
                                    >
                                      {previewLoadingIds[m.id] ? 'Đang tải' : attachmentPreviewUrls[m.id] ? 'Ẩn' : 'Xem'}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => downloadAttachment(m)}
                                    className={`shrink-0 rounded-lg p-1 transition-colors cursor-pointer ${
                                      mine ? 'hover:bg-white/20 text-white' : 'hover:bg-slate-200 text-slate-600'
                                    }`}
                                    title="Tải file"
                                  >
                                    <Download size={14} />
                                  </button>
                                </div>
                                {attachmentPreviewUrls[m.id] && (
                                  <div className={`overflow-hidden rounded-xl border ${mine ? 'border-white/20 bg-white/10' : 'border-black/[0.08] bg-white'}`}>
                                    {isImageAttachment(m) ? (
                                      <img src={attachmentPreviewUrls[m.id]} alt={m.attachment_name} className="max-h-72 w-full object-contain" />
                                    ) : (
                                      <iframe src={attachmentPreviewUrls[m.id]} title={m.attachment_name} className="h-72 w-full bg-white" />
                                    )}
                                  </div>
                                )}
                              </div>
                            )}

                            <div className={`mt-2 flex items-center gap-2 text-[10px] ${mine ? 'justify-end text-white/70' : 'text-slate-400'}`}>
                              <span>{m.created_at ? new Date(m.created_at).toLocaleString('vi-VN') : '-'}</span>
                              {writable && mine && !m.retracted_at && (
                                <button
                                  type="button"
                                  onClick={() => retractMessage(m)}
                                  disabled={busy}
                                  className="rounded-md px-1.5 py-0.5 font-semibold text-white/80 hover:bg-white/20 disabled:opacity-60 cursor-pointer transition-colors"
                                >
                                  Thu hồi
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Input form */}
                <form onSubmit={sendMessage} className="p-4 border-t border-slate-100 bg-white">
                  {selectedFile && (
                    <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-[#bfe0ff]/80 bg-[#e8f1fb] px-3.5 py-2 text-xs text-[#005bb5]">
                      <div className="min-w-0 flex items-center gap-2">
                        <Paperclip size={14} className="shrink-0" />
                        <span className="truncate font-semibold">{selectedFile.name}</span>
                        <span className="shrink-0 text-[#034ea1] font-medium">{formatChatBytes(selectedFile.size)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFile(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                        className="rounded-md p-0.5 text-blue-600 hover:bg-blue-100 hover:text-blue-800 transition-colors cursor-pointer"
                        title="Bỏ chọn file"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  <div className="relative">
                    <textarea
                      value={draft}
                      onChange={e => setDraft(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          sendMessage();
                        }
                      }}
                      disabled={!writable || sending}
                      placeholder="Nhập tin nhắn..."
                      rows={2}
                      className="w-full resize-none border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#034ea1]/20 focus:border-[#034ea1] transition-all bg-slate-50/50 focus:bg-white disabled:opacity-50"
                    />
                  </div>

                  <div className="mt-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        disabled={!writable || sending}
                        className="hidden"
                        onChange={e => {
                          const f = e.target.files?.[0];
                          if (f) {
                            if (f.size > 10 * 1024 * 1024) {
                              alert('File vượt quá 10 MB. Vui lòng nén hoặc chọn file nhỏ hơn.');
                              e.target.value = '';
                              return;
                            }
                            setSelectedFile(f);
                          }
                        }}
                      />
                      <button
                        type="button"
                        disabled={!writable || sending}
                        onClick={() => fileInputRef.current?.click()}
                        className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#034ea1] p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Paperclip size={15} />
                        <span>Đính kèm file</span>
                      </button>
                      <span className="text-[11px] text-slate-400 hidden sm:inline">
                        Tối đa 10 MB (Shift+Enter để xuống dòng)
                      </span>
                    </div>

                    <button
                      type="submit"
                      disabled={(!draft.trim() && !selectedFile) || !writable || sending}
                      className="bg-[#034ea1] hover:bg-[#023b7a] active:scale-[0.98] text-white px-4 py-2 rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-40"
                    >
                      <span>{sending ? 'Đang gửi...' : 'Gửi'}</span>
                      <Send size={13} />
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <div className="p-8 text-center text-xs text-slate-400">Chọn cuộc trò chuyện để bắt đầu.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

type Question = { id: string; question: string; answer: string | null; created_at: string; answered_at: string | null; revision: number; asker_name?: string };
export function ClassQuestions({ token, user, c }: { token: string; user: any; c: AcademicClassSummary }) {
  const [rows, setRows] = useState<Question[]>([]);
  const [filter, setFilter] = useState<'all' | 'pending' | 'answered'>('all');
  const [search, setSearch] = useState('');
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [answeringId, setAnsweringId] = useState<string | null>(null);
  const [newQuestion, setNewQuestion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    const list = await academicApi(token, `/api/campaigns/${c.id}/questions`, 'GET', undefined, signal);
    setRows(list);
    setAnswerDrafts(prev => {
      const next = { ...prev };
      list.forEach((q: Question) => {
        if (next[q.id] === undefined) next[q.id] = q.answer || '';
      });
      return next;
    });
  }, [token, c.id]);

  useEffect(() => {
    const a = new AbortController();
    let lastLoadTime = Date.now();
    const update = (e?: Event) => {
      if (e?.type === 'visibilitychange') {
        if (document.visibilityState !== 'visible') return;
        const now = Date.now();
        if (now - lastLoadTime < 30_000) return;
        lastLoadTime = now;
      }
      if (document.visibilityState === 'visible') load(a.signal).catch(e => { if (e.name !== 'AbortError') setError(e.message); });
    };
    update();
    document.addEventListener('visibilitychange', update);
    window.addEventListener('api-data-changed', update);
    window.addEventListener('api-force-refresh', update);
    return () => {
      a.abort();
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('api-data-changed', update);
      window.removeEventListener('api-force-refresh', update);
    };
  }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(e.message || 'Thao tác thất bại.');
    } finally {
      setBusy(false);
    }
  };

  const handleAnswer = async (q: Question) => {
    const answer = String(answerDrafts[q.id] || '').trim();
    if (!answer) { toast.warning('Vui lòng nhập câu trả lời.'); return; }
    setAnsweringId(q.id);
    try {
      await academicApi(token, `/api/admin/campaigns/${c.id}/questions/${q.id}`, 'PUT', { answer, expectedRevision: q.revision });
      await load();
      toast.success('Đã lưu câu trả lời.');
    } catch (e: any) {
      toast.error(e.message || 'Lưu câu trả lời thất bại.');
    } finally {
      setAnsweringId(null);
    }
  };

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    const qText = newQuestion.trim();
    if (!qText || submitting) return;
    setSubmitting(true);
    try {
      await academicApi(token, `/api/campaigns/${c.id}/questions`, 'POST', { question: qText });
      setNewQuestion('');
      await load();
      toast.success('Đã gửi câu hỏi tới Khoa.');
    } catch (err: any) {
      toast.error(err.message || 'Gửi câu hỏi thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  const pendingCount = rows.filter(q => !q.answer).length;
  const answeredCount = rows.filter(q => !!q.answer).length;

  const filtered = rows.filter(q => {
    if (filter === 'pending' && q.answer) return false;
    if (filter === 'answered' && !q.answer) return false;
    if (search.trim()) {
      const s = search.toLowerCase();
      const matchQ = q.question.toLowerCase().includes(s);
      const matchA = (q.answer || '').toLowerCase().includes(s);
      const matchAsker = (q.asker_name || '').toLowerCase().includes(s);
      return matchQ || matchA || matchAsker;
    }
    return true;
  });

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {error && (
        <div role="alert" className="rounded-xl border border-red-200/80 bg-[#fee2e2] p-4 text-xs font-medium text-[#d70015]">
          {error}
        </div>
      )}

      {/* Main card */}
      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 bg-[#f8fafc] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="font-bold text-slate-900 flex items-center gap-2 text-base">
              <CircleHelp size={18} className="text-[#034ea1]" /> Hỏi đáp với Khoa CNTT
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              {user.role === 'admin'
                ? `Còn ${pendingCount} câu hỏi đang chờ phản hồi. Câu trả lời sẽ hiển thị cho toàn bộ sinh viên/giảng viên trong nhóm môn.`
                : 'Đặt câu hỏi và nhận giải đáp từ Khoa CNTT. Câu hỏi đã trả lời sẽ được chia sẻ cho cả nhóm môn.'}
            </p>
          </div>
          {user.role !== 'admin' && c.status === 'active' ? (
            <button
              type="button"
              onClick={() => {
                const el = document.getElementById('class-question-form');
                el?.scrollIntoView({ behavior: 'smooth' });
                el?.querySelector('textarea')?.focus();
              }}
              className="bg-[#034ea1] hover:bg-[#023a7a] active:scale-[0.98] text-white px-3.5 py-1.5 rounded-xl text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-all cursor-pointer self-start sm:self-auto"
            >
              <Send size={13} /> Đặt câu hỏi cho Khoa
            </button>
          ) : (
            <button
              type="button"
              onClick={() => load()}
              disabled={busy}
              className="bg-white text-slate-700 border border-slate-200 px-3 py-1.5 rounded-xl hover:bg-slate-50 active:scale-[0.98] text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-all cursor-pointer self-start sm:self-auto disabled:opacity-50"
            >
              <RefreshCw size={13} className={`text-slate-500 ${busy ? 'animate-spin' : ''}`} /> Tải lại
            </button>
          )}
        </div>

        {/* Filter bar */}
        <div className="px-5 py-3 border-b border-slate-100 bg-white flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 p-1 bg-slate-100/80 rounded-xl text-xs font-semibold">
            <button
              onClick={() => setFilter('all')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                filter === 'all' ? 'bg-white text-[#034ea1] shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tất cả ({rows.length})
            </button>
            <button
              onClick={() => setFilter('pending')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                filter === 'pending' ? 'bg-white text-[#034ea1] shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Chờ trả lời ({pendingCount})
            </button>
            <button
              onClick={() => setFilter('answered')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                filter === 'answered' ? 'bg-white text-[#034ea1] shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Đã trả lời ({answeredCount})
            </button>
          </div>

          <div className="relative min-w-[220px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Tìm câu hỏi, người hỏi..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#034ea1]/20 focus:border-[#034ea1] transition-all text-slate-800 placeholder-slate-400"
            />
          </div>
        </div>

        {/* Question List */}
        <div className="divide-y divide-slate-100">
          {!filtered.length ? (
            <div className="py-12 px-4 text-center">
              <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-400 mx-auto flex items-center justify-center mb-2.5">
                <CircleHelp size={20} />
              </div>
              <p className="text-xs text-slate-500 font-medium">
                {rows.length === 0
                  ? 'Chưa có câu hỏi nào trong nhóm môn.'
                  : 'Không tìm thấy câu hỏi phù hợp với bộ lọc.'}
              </p>
            </div>
          ) : (
            filtered.map(q => {
              const isAnswered = !!q.answer;
              return (
                <article key={q.id} className="p-5 transition-colors hover:bg-slate-50/50">
                  {user.role === 'admin' ? (
                    <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_1.3fr] gap-5">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 mb-2">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            isAnswered
                              ? 'bg-[#dcfce7] text-[#1d833f] border border-emerald-200/60'
                              : 'bg-[#ffedd5] text-[#b25e00] border border-amber-200/60'
                          }`}>
                            {isAnswered ? 'Đã trả lời' : 'Chờ phản hồi'}
                          </span>
                          <span className="text-xs text-slate-400">
                            {q.created_at ? new Date(q.created_at).toLocaleString('vi-VN') : ''}
                          </span>
                        </div>
                        {q.asker_name && (
                          <div className="text-xs font-semibold text-slate-800 mb-2">
                            Người hỏi: <span className="text-[#034ea1]">{q.asker_name}</span>
                          </div>
                        )}
                        <div className="text-xs font-medium text-slate-800 whitespace-pre-wrap bg-[#f8fafc] border border-slate-200/80 rounded-xl p-3.5 leading-relaxed">
                          {q.question}
                        </div>
                      </div>

                      <div className="space-y-3">
                        <textarea
                          value={answerDrafts[q.id] ?? (q.answer || '')}
                          onChange={e => setAnswerDrafts(prev => ({ ...prev, [q.id]: e.target.value }))}
                          rows={4}
                          disabled={c.status !== 'active'}
                          placeholder="Nhập câu trả lời của Khoa..."
                          className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-[#034ea1]/20 focus:border-[#034ea1] outline-none transition-all bg-[#f8fafc]/50 focus:bg-white resize-y font-medium text-slate-700 leading-relaxed disabled:opacity-50"
                        />
                        <div className="flex items-center justify-between gap-3">
                          <div className="text-[11px] text-slate-400">
                            {q.answered_at ? `Đã trả lời lúc ${new Date(q.answered_at).toLocaleString('vi-VN')}` : 'Chưa có câu trả lời'}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAnswer(q)}
                            disabled={answeringId === q.id || c.status !== 'active'}
                            className="bg-[#034ea1] hover:bg-[#023a7a] active:scale-[0.98] text-white px-3.5 py-1.5 rounded-xl text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                          >
                            {answeringId === q.id ? <RefreshCw size={13} className="animate-spin" /> : <Save size={13} />}
                            <span>{isAnswered ? 'Cập nhật trả lời' : 'Lưu câu trả lời'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              isAnswered
                                ? 'bg-[#dcfce7] text-[#1d833f] border border-emerald-200/60'
                                : 'bg-[#ffedd5] text-[#b25e00] border border-amber-200/60'
                            }`}>
                              {isAnswered ? 'Đã trả lời' : 'Chờ phản hồi'}
                            </span>
                            <span className="text-[11px] text-slate-400">
                              {q.created_at ? new Date(q.created_at).toLocaleString('vi-VN') : ''}
                            </span>
                          </div>
                          <p className="font-semibold text-sm text-slate-900 whitespace-pre-wrap leading-relaxed pt-1">
                            {q.question}
                          </p>
                          {q.asker_name && (
                            <p className="text-[11px] text-slate-400">Người hỏi: {q.asker_name}</p>
                          )}
                        </div>
                      </div>

                      {q.answer ? (
                        <div className="bg-[#e8f1fb]/50 border border-blue-100 rounded-xl p-4 text-xs text-slate-800 space-y-1 mt-2">
                          <div className="font-bold text-[#034ea1] text-xs flex items-center gap-1.5">
                            <CheckCircle2 size={14} className="text-blue-600" /> Khoa Công nghệ Thông tin trả lời:
                          </div>
                          <p className="text-xs whitespace-pre-wrap leading-relaxed text-slate-800 pt-1">
                            {q.answer}
                          </p>
                          {q.answered_at && (
                            <div className="text-[10px] text-slate-400 pt-1">
                              Trả lời lúc {new Date(q.answered_at).toLocaleString('vi-VN')}
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-amber-700/80 italic bg-amber-50/60 border border-amber-100 rounded-xl p-3">
                          Câu hỏi đã được gửi đến Khoa và đang chờ phản hồi.
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* Student/Lecturer asking form */}
      {user.role !== 'admin' && c.status === 'active' && (
        <form id="class-question-form" onSubmit={handleAsk} className="bg-white border border-slate-200/80 rounded-2xl shadow-xs p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <div className="w-7 h-7 rounded-lg bg-blue-50 text-[#034ea1] flex items-center justify-center">
              <Send size={15} />
            </div>
            <div>
              <h4 className="font-bold text-sm text-slate-900">Đặt câu hỏi mới cho Khoa</h4>
              <p className="text-[11px] text-slate-400">Câu hỏi sẽ được chuyển đến ban điều phối học phần của Khoa.</p>
            </div>
          </div>

          <textarea
            value={newQuestion}
            onChange={e => setNewQuestion(e.target.value)}
            required
            maxLength={2000}
            rows={3}
            placeholder="Nhập nội dung thắc mắc hoặc câu hỏi cần giải đáp..."
            className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-xs focus:ring-2 focus:ring-[#034ea1]/20 focus:border-[#034ea1] outline-none transition-all bg-slate-50/50 focus:bg-white resize-y font-medium text-slate-700 leading-relaxed"
          />

          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-slate-400">
              {newQuestion.length}/2000 ký tự
            </span>
            <button
              type="submit"
              disabled={!newQuestion.trim() || submitting}
              className="bg-[#034ea1] hover:bg-[#023a7a] active:scale-[0.98] text-white px-4 py-2 rounded-xl text-xs font-bold shadow-xs flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-40"
            >
              <span>{submitting ? 'Đang gửi...' : 'Gửi câu hỏi'}</span>
              <Send size={13} />
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

const AUTO_NOTIFICATION_GROUPS: {
  id: 'schedule' | 'event';
  title: string;
  items: {
    key: AutoNotificationKey;
    label: string;
    audience: string;
    projectOnly?: boolean;
  }[];
}[] = [
  {
    id: 'schedule',
    title: 'Theo lịch (07:05 hằng ngày, trước hạn 72h)',
    items: [
      { key: 'gradingReminder', label: 'Nhắc hạn chấm điểm', audience: 'GVHD, GVNX' },
      { key: 'submissionReminder', label: 'Nhắc hạn nộp báo cáo', audience: 'Sinh viên' },
    ],
  },
  {
    id: 'event',
    title: 'Theo sự kiện',
    items: [
      { key: 'evaluationComplete', label: 'Hoàn tất đánh giá', audience: 'Sinh viên' },
      { key: 'submissionReceived', label: 'Xác nhận đã nhận bài nộp', audience: 'Sinh viên' },
      { key: 'submissionReview', label: 'Phản hồi / yêu cầu sửa bài', audience: 'Sinh viên' },
      { key: 'reviewerAssigned', label: 'Phân công GVNX', audience: 'GVNX', projectOnly: true },
      { key: 'assignmentUpdated', label: 'Cập nhật phân công GVHD', audience: 'Sinh viên' },
      { key: 'advisorChange', label: 'Đổi GVHD', audience: 'GVHD, Sinh viên' },
    ],
  },
];

const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
  course_announcement: 'Thông báo nhóm môn',
  course_grading_reminder: 'Nhắc hạn chấm điểm',
  lecturer_grade_pending_reminder: 'Nhắc hạn chấm điểm',
  course_submission_reminder: 'Nhắc hạn nộp báo cáo',
  final_report_due_reminder: 'Nhắc hạn nộp báo cáo',
  course_evaluation_complete: 'Hoàn tất đánh giá',
  grade_submitted: 'Hoàn tất đánh giá',
  course_submission_received: 'Đã nhận bài nộp',
  submission_review: 'Yêu cầu sửa bài',
  reviewer_assigned: 'Phân công GVNX',
  course_assignment: 'Cập nhật phân công',
  advisor_change_requested: 'Yêu cầu đổi GVHD',
  advisor_change_approved: 'Duyệt đổi GVHD',
  advisor_change_rejected: 'Từ chối đổi GVHD',
  advisor_change_released: 'Bàn giao GVHD',
  advisor_change_assigned: 'Nhận phân công GVHD',
};

const NOTIFICATION_STATUS_META: Record<string, { label: string; cls: string }> = {
  sent: { label: 'Đã gửi', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  queued: { label: 'Đang chờ', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  website_only: { label: 'Chỉ Web', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  failed: { label: 'Lỗi', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
};

const MODE_OPTIONS: { value: AutoNotificationMode; label: string }[] = [
  { value: 'off', label: 'Tắt' },
  { value: 'website_only', label: 'Chỉ Web' },
  { value: 'website_and_email', label: 'Web + Email' },
];

function normalizeSearchText(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}

export function AutoNotificationDialog({
  open,
  onClose,
  token,
  campaign,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  token: string;
  campaign: CampaignSummary;
  onSaved: () => Promise<void>;
}) {
  const savedConfig: AutoNotificationConfig = {
    ...DEFAULT_AUTO_NOTIFICATIONS,
    ...(campaign.settings.autoNotifications || {}),
  };
  const savedKey = JSON.stringify(savedConfig);
  const [draft, setDraft] = useState<AutoNotificationConfig>(savedConfig);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(JSON.parse(savedKey));
  }, [campaign.id, campaign.revision, savedKey, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  const visibleGroups = AUTO_NOTIFICATION_GROUPS.map(g => ({
    ...g,
    items: g.items.filter(item => !item.projectOnly || campaign.group === 'project'),
  }));
  const visibleKeys = visibleGroups.flatMap(g => g.items.map(i => i.key));
  const isDirty = visibleKeys.some(k => draft[k] !== savedConfig[k]);
  const readOnly = saving || campaign.status === 'archived' || !!campaign.pendingMigration;

  const saveConfig = async () => {
    setSaving(true);
    try {
      const res: any = await academicApi(token, `/api/admin/campaigns/${campaign.id}/settings`, 'PUT', {
        expectedRevision: campaign.revision,
        settings: { autoNotifications: draft },
      });
      const cleanup = res?.queuedCleanup;
      const parts = ['Đã lưu cấu hình thông báo tự động.'];
      if (cleanup?.deleted) parts.push(`Đã xóa ${cleanup.deleted} email đang chờ.`);
      if (cleanup?.convertedToWebOnly) parts.push(`Đã chuyển ${cleanup.convertedToWebOnly} email đang chờ sang Chỉ Web.`);
      toast.success(parts.join(' '));
      await onSaved();
    } catch (err: any) {
      toast.error(err.message || 'Không thể lưu cấu hình.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-[1px] p-4"
      onClick={e => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Thông báo và email tự động"
        className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <SlidersHorizontal size={16} className="text-[#034ea1]" />
            Thông báo tự động
          </h3>
          <button
            type="button"
            aria-label="Đóng cửa sổ"
            disabled={saving}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="px-5 py-4 overflow-y-auto space-y-4 flex-1">
          {visibleGroups.map(group => (
            <div key={group.id} className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                {group.id === 'schedule' ? <Clock size={12} className="text-[#034ea1]" /> : <Bell size={12} className="text-[#034ea1]" />}
                <span>{group.title}</span>
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden bg-white">
                {group.items.map(item => {
                  const value = draft[item.key];
                  return (
                    <div
                      key={item.key}
                      className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50/60 transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-xs font-semibold text-slate-900">{item.label}</span>
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                          {item.audience}
                        </span>
                      </div>

                      <div
                        role="radiogroup"
                        aria-label={item.label}
                        className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200/80 shrink-0"
                      >
                        {MODE_OPTIONS.map(opt => {
                          const active = value === opt.value;
                          const activeStyle =
                            opt.value === 'website_and_email'
                              ? 'bg-[#034ea1] text-white shadow-2xs'
                              : opt.value === 'website_only'
                              ? 'bg-white text-[#034ea1] ring-1 ring-[#034ea1]/25 shadow-2xs'
                              : 'bg-slate-700 text-white shadow-2xs';
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              disabled={readOnly}
                              onClick={() => setDraft(prev => ({ ...prev, [item.key]: opt.value }))}
                              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                active ? activeStyle : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2 shrink-0">
          {isDirty && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={readOnly}
              onClick={() => setDraft(savedConfig)}
            >
              Khôi phục
            </Button>
          )}
          <Button type="button" variant="secondary" size="sm" disabled={saving} onClick={onClose}>
            Đóng
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={readOnly || !isDirty}
            leadingIcon={<Save size={13} />}
            onClick={saveConfig}
          >
            {saving ? 'Đang lưu...' : 'Lưu cấu hình tự động'}
          </Button>
        </div>
      </div>
    </div>
  );
}

type AudienceMode = 'students' | 'lecturers' | 'all' | 'custom';
type RecipientCandidate = {
  email: string;
  name: string;
  role: 'student' | 'lecturer';
  studentId?: string;
  classCodes?: string[];
  workUnit?: string;
  roles?: string[];
  count?: number;
};

const AUDIENCE_OPTIONS: { value: AudienceMode; label: string }[] = [
  { value: 'students', label: 'Sinh viên' },
  { value: 'lecturers', label: 'Giảng viên' },
  { value: 'all', label: 'SV & GV' },
  { value: 'custom', label: 'Cá nhân cụ thể' },
];

type CampaignNotificationRow = {
  id: number;
  recipient_email: string;
  recipient_name?: string;
  student_id?: string | null;
  type: string;
  subject: string;
  body: string;
  status: string;
  error?: string | null;
  created_at?: string;
  sent_at?: string | null;
};

type CampaignNotificationPage = {
  items: CampaignNotificationRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  counts: { total: number; queued: number; sent: number; website_only: number; failed: number };
};

function CampaignNotificationList({
  token,
  campaignId,
  refreshSignal,
}: {
  token: string;
  campaignId: string;
  refreshSignal: number;
}) {
  const [data, setData] = useState<CampaignNotificationPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (statusFilter) params.set('status', statusFilter);
      if (typeFilter) params.set('type', typeFilter);
      if (appliedSearch) params.set('q', appliedSearch);
      const res = await academicApi<CampaignNotificationPage>(
        token,
        `/api/admin/campaigns/${campaignId}/notifications?${params.toString()}`,
        'GET'
      );
      setData(res);
    } catch (err: any) {
      toast.error(err.message || 'Không tải được danh sách thông báo.');
    } finally {
      setLoading(false);
    }
  }, [token, campaignId, page, statusFilter, typeFilter, appliedSearch]);

  useEffect(() => {
    loadList();
  }, [loadList, refreshSignal]);

  const deleteByIds = async (ids: number[]) => {
    setActionBusy(true);
    try {
      await academicApi(token, `/api/admin/campaigns/${campaignId}/notifications`, 'DELETE', { ids });
      toast.success('Đã xóa thông báo.');
      await loadList();
    } catch (err: any) {
      toast.error(err.message || 'Không thể xóa thông báo.');
    } finally {
      setActionBusy(false);
    }
  };

  const clearQueued = async () => {
    if (!confirm(`Xóa toàn bộ ${data?.counts.queued || 0} email đang chờ trong nhóm môn này?`)) return;
    setActionBusy(true);
    try {
      const res = await academicApi<{ deleted: number }>(token, `/api/admin/campaigns/${campaignId}/notifications`, 'DELETE', { status: 'queued' });
      toast.success(`Đã xóa ${res.deleted} email đang chờ.`);
      await loadList();
    } catch (err: any) {
      toast.error(err.message || 'Không thể xóa hàng đợi.');
    } finally {
      setActionBusy(false);
    }
  };

  const sendQueuedNow = async () => {
    setActionBusy(true);
    try {
      const res = await academicApi<any>(token, '/api/admin/notifications/send-queued', 'POST', { mode: 'quota' });
      toast.success(`Đã gửi ${res.sent || 0} email${res.failed ? `, lỗi ${res.failed}` : ''}.`);
      await loadList();
    } catch (err: any) {
      toast.error(err.message || 'Không thể gửi hàng đợi.');
    } finally {
      setActionBusy(false);
    }
  };

  const counts = data?.counts || { total: 0, queued: 0, sent: 0, website_only: 0, failed: 0 };
  const items = data?.items || [];

  return (
    <section
      className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden"
      aria-label="Danh sách thông báo đã tạo"
    >
      <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-bold text-slate-900 text-sm">Danh sách thông báo</h3>
          <div className="inline-flex flex-wrap items-center gap-1 text-[11px]">
            {[
              ['', 'Tất cả', counts.total],
              ['sent', 'Đã gửi', counts.sent],
              ['queued', 'Đang chờ', counts.queued],
              ['website_only', 'Chỉ Web', counts.website_only],
              ['failed', 'Lỗi', counts.failed],
            ].map(([key, label, cnt]) => {
              const active = statusFilter === key;
              return (
                <button
                  key={String(key)}
                  type="button"
                  onClick={() => {
                    setStatusFilter(String(key));
                    setPage(1);
                  }}
                  className={`px-2 py-0.5 rounded-full font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#034ea1] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {label} · {cnt}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {counts.queued > 0 && (
            <>
              <Button type="button" size="sm" variant="secondary" disabled={actionBusy} onClick={sendQueuedNow}>
                Gửi chờ ({counts.queued})
              </Button>
              <Button type="button" size="sm" variant="secondary" disabled={actionBusy} onClick={clearQueued}>
                Xóa hàng đợi
              </Button>
            </>
          )}
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              aria-label="Tìm thông báo"
              value={searchInput}
              onChange={e => setSearchInput(e.target.value)}
              placeholder="Tìm người nhận, tiêu đề..."
              className="pl-7 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg w-48 focus:outline-none focus:border-[#034ea1] focus:bg-white"
            />
          </div>
          <select
            aria-label="Lọc loại thông báo"
            value={typeFilter}
            onChange={e => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#034ea1] focus:bg-white"
          >
            <option value="">Tất cả loại</option>
            {Object.entries(NOTIFICATION_TYPE_LABELS)
              .filter(([k], idx, arr) => arr.findIndex(([, lbl]) => lbl === NOTIFICATION_TYPE_LABELS[k]) === idx)
              .map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
          </select>
          <button
            type="button"
            aria-label="Tải lại danh sách thông báo"
            disabled={loading}
            onClick={loadList}
            className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {loading && !data ? (
        <div className="py-10 text-center text-xs text-slate-400">Đang tải danh sách thông báo...</div>
      ) : items.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-400">Chưa có thông báo nào phù hợp.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 text-[11px] font-semibold text-slate-500 border-b border-slate-100">
                <th className="py-2.5 pl-4 pr-2 w-6"></th>
                <th className="py-2.5 px-3">Người nhận</th>
                <th className="py-2.5 px-3">Loại</th>
                <th className="py-2.5 px-3">Tiêu đề</th>
                <th className="py-2.5 px-3">Trạng thái</th>
                <th className="py-2.5 px-3">Thời gian</th>
                <th className="py-2.5 pl-2 pr-4 text-right w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map(row => {
                const expanded = expandedId === row.id;
                const st = NOTIFICATION_STATUS_META[row.status] || { label: row.status, cls: 'bg-slate-100 text-slate-600 border-slate-200' };
                return (
                  <tr
                    key={row.id}
                    className={`transition-colors ${expanded ? 'bg-blue-50/30' : 'hover:bg-slate-50/70'}`}
                  >
                    <td className="py-2.5 pl-4 pr-2 align-top">
                      <button
                        type="button"
                        aria-label={expanded ? 'Thu gọn nội dung' : 'Xem nội dung'}
                        onClick={() => setExpandedId(expanded ? null : row.id)}
                        className="text-slate-400 hover:text-slate-700 cursor-pointer mt-0.5"
                      >
                        {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </button>
                    </td>
                    <td className="py-2.5 px-3 align-top">
                      <div className="font-semibold text-slate-800">
                        {row.recipient_name || row.recipient_email}
                        {row.student_id && <span className="text-slate-400 font-normal ml-1.5 font-mono text-[11px]">{row.student_id}</span>}
                      </div>
                      {row.recipient_name && <div className="text-[11px] text-slate-400 font-mono">{row.recipient_email}</div>}
                    </td>
                    <td className="py-2.5 px-3 align-top whitespace-nowrap text-slate-600">
                      {NOTIFICATION_TYPE_LABELS[row.type] || row.type}
                    </td>
                    <td className="py-2.5 px-3 align-top max-w-md">
                      <button
                        type="button"
                        onClick={() => setExpandedId(expanded ? null : row.id)}
                        className="text-left font-medium text-slate-800 hover:text-[#034ea1] cursor-pointer line-clamp-1"
                      >
                        {row.subject}
                      </button>
                      {expanded && (
                        <div className="mt-2 p-3 rounded-lg bg-white border border-slate-200/80 text-slate-700 whitespace-pre-wrap leading-relaxed text-[11px]">
                          {row.body}
                          {row.error && (
                            <div className="mt-2 pt-2 border-t border-rose-100 text-rose-700 font-medium">
                              Lỗi: {row.error}
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 align-top whitespace-nowrap">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${st.cls}`}>
                        {st.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 align-top whitespace-nowrap text-[11px] text-slate-500 font-mono">
                      {row.sent_at || row.created_at || '—'}
                    </td>
                    <td className="py-2.5 pl-2 pr-4 align-top text-right">
                      <button
                        type="button"
                        aria-label="Xóa thông báo"
                        disabled={actionBusy}
                        onClick={() => deleteByIds([row.id])}
                        className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {data && data.totalPages > 1 && (
        <div className="px-5 py-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <span>
            Trang {data.page}/{data.totalPages} · {data.total} thông báo
          </span>
          <div className="flex items-center gap-1.5">
            <Button type="button" size="sm" variant="secondary" disabled={page <= 1 || loading} onClick={() => setPage(p => p - 1)}>
              Trước
            </Button>
            <Button type="button" size="sm" variant="secondary" disabled={page >= data.totalPages || loading} onClick={() => setPage(p => p + 1)}>
              Sau
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

export function ClassAnnouncement({
  token,
  c,
  campaign,
  classes = [],
  filters = {},
  onScopeChange,
  autoOpenSettings = false,
  onCloseAutoSettings,
  onCampaignSaved,
}: {
  token: string;
  c: AcademicClassSummary;
  campaign?: CampaignSummary;
  classes?: AcademicClassSummary[];
  filters?: Record<string, string>;
  scopeLabel?: string;
  onScopeChange?: (patch: Record<string, string>) => void;
  autoOpenSettings?: boolean;
  onCloseAutoSettings?: () => void;
  onCampaignSaved?: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<any>(null);
  const [audience, setAudience] = useState<AudienceMode>('students');
  const [settingsOpen, setSettingsOpen] = useState(autoOpenSettings);
  const [candidates, setCandidates] = useState<{ lecturers: RecipientCandidate[]; students: RecipientCandidate[] } | null>(null);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [pickerRole, setPickerRole] = useState<'all' | 'lecturer' | 'student'>('all');
  const [pickerQuery, setPickerQuery] = useState('');
  const [selectedRecipients, setSelectedRecipients] = useState<RecipientCandidate[]>([]);
  const [listRefresh, setListRefresh] = useState(0);
  const formRef = useRef<HTMLFormElement | null>(null);

  const filterKey = JSON.stringify(filters);

  useEffect(() => {
    if (autoOpenSettings) setSettingsOpen(true);
  }, [autoOpenSettings]);

  useEffect(() => {
    setPreview(null);
    setCandidates(null);
  }, [c.id, filterKey]);

  useEffect(() => {
    if (audience !== 'custom') return;
    let cancelled = false;
    setLoadingCandidates(true);
    const params = new URLSearchParams();
    if (filters.courseCode) params.set('courseCode', filters.courseCode);
    if (filters.classId) params.set('classId', filters.classId);
    const qs = params.toString();
    academicApi<{ lecturers: RecipientCandidate[]; students: RecipientCandidate[] }>(
      token,
      `/api/admin/campaigns/${c.id}/announcements/recipients${qs ? `?${qs}` : ''}`,
      'GET'
    )
      .then(res => {
        if (cancelled) return;
        setCandidates(res);
        const validSet = new Set([
          ...res.lecturers.map(x => x.email.toLowerCase()),
          ...res.students.map(x => x.email.toLowerCase()),
        ]);
        setSelectedRecipients(prev => prev.filter(item => validSet.has(item.email.toLowerCase())));
      })
      .catch(err => {
        if (!cancelled) toast.error(err.message || 'Không tải được danh sách người nhận.');
      })
      .finally(() => {
        if (!cancelled) setLoadingCandidates(false);
      });
    return () => {
      cancelled = true;
    };
  }, [audience, token, c.id, filterKey]);

  const closeSettings = () => {
    setSettingsOpen(false);
    onCloseAutoSettings?.();
  };

  const selectedEmailSet = new Set(selectedRecipients.map(r => r.email.toLowerCase()));
  const toggleRecipient = (person: RecipientCandidate) => {
    setPreview(null);
    const key = person.email.toLowerCase();
    setSelectedRecipients(prev =>
      prev.some(r => r.email.toLowerCase() === key)
        ? prev.filter(r => r.email.toLowerCase() !== key)
        : [...prev, person]
    );
  };

  const allCandidates: RecipientCandidate[] = candidates
    ? [
        ...(pickerRole === 'student' ? [] : candidates.lecturers),
        ...(pickerRole === 'lecturer' ? [] : candidates.students),
      ]
    : [];
  const normalizedQuery = normalizeSearchText(pickerQuery);
  const filteredCandidates = normalizedQuery
    ? allCandidates.filter(person => {
        const hay = normalizeSearchText(
          `${person.name} ${person.studentId || ''} ${person.email} ${(person.classCodes || []).join(' ')} ${person.workUnit || ''}`
        );
        return hay.includes(normalizedQuery);
      })
    : allCandidates;

  const courseCodes = [...new Set(classes.map(item => item.courseCode))];
  const visibleClasses = classes.filter(item => !filters.courseCode || item.courseCode === filters.courseCode);

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <section className="bg-white border border-slate-200/80 rounded-2xl shadow-xs p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
            <Bell size={16} className="text-[#034ea1]" /> Soạn thông báo nhóm môn
          </h3>
          <div className="flex items-center gap-2">
            {campaign && onCampaignSaved && (
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 hover:text-[#034ea1] transition-colors cursor-pointer"
              >
                <SlidersHorizontal size={13} className="text-[#034ea1]" />
                <span>Thông báo tự động</span>
              </button>
            )}
            <Link
              to="/system/notifications"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-500 hover:text-[#034ea1] hover:bg-slate-50 transition-colors"
            >
              <span>Toàn hệ thống</span>
              <ArrowUpRight size={13} />
            </Link>
          </div>
        </div>

        <form
          ref={formRef}
          className="space-y-3.5"
          onChange={() => setPreview(null)}
          onSubmit={async e => {
            e.preventDefault();
            if (audience === 'custom' && selectedRecipients.length === 0) {
              toast.error('Vui lòng chọn ít nhất một người nhận.');
              return;
            }
            const f = new FormData(e.currentTarget);
            setBusy(true);
            setPreview(null);
            try {
              const res = await academicApi(token, `/api/admin/campaigns/${c.id}/announcements/preview`, 'POST', {
                subject: f.get('subject'),
                body: f.get('body'),
                deliveryMode: f.get('deliveryMode'),
                audience,
                ...(audience === 'custom' ? { recipientEmails: selectedRecipients.map(r => r.email) } : {}),
                ...filters,
              });
              setPreview(res);
            } catch (err: any) {
              toast.error(err.message || 'Lỗi kiểm tra người nhận.');
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="radiogroup"
              aria-label="Đối tượng nhận thông báo"
              className="inline-flex flex-wrap items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200/80"
            >
              {AUDIENCE_OPTIONS.map(opt => {
                const active = audience === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => {
                      setAudience(opt.value);
                      setPreview(null);
                    }}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                      active ? 'bg-[#034ea1] text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {onScopeChange && classes.length > 0 && (
              <div className="flex flex-wrap items-center gap-2" aria-label="Phạm vi thông báo">
                <select
                  aria-label="Gửi tới học phần"
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#034ea1]"
                  value={filters.courseCode || ''}
                  onChange={e => onScopeChange({ courseCode: e.target.value, classId: '' })}
                >
                  <option value="">Toàn nhóm môn</option>
                  {courseCodes.map(code => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Gửi tới lớp"
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#034ea1]"
                  value={filters.classId || ''}
                  onChange={e => onScopeChange({ classId: e.target.value })}
                >
                  <option value="">Tất cả lớp</option>
                  {visibleClasses.map(item => (
                    <option key={item.id} value={item.id}>
                      {item.code}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {audience === 'custom' && (
            <div className="space-y-2">
              {selectedRecipients.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedRecipients.map(person => (
                    <span
                      key={person.email}
                      className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-0.5 rounded-full bg-blue-50 text-[#034ea1] border border-blue-200/80 text-[11px] font-medium"
                    >
                      <span className="font-semibold">{person.name}</span>
                      <span className="text-[10px] text-slate-500">
                        {person.role === 'lecturer' ? 'GV' : person.studentId || 'SV'}
                      </span>
                      <button
                        type="button"
                        aria-label={`Bỏ chọn ${person.name}`}
                        onClick={() => toggleRecipient(person)}
                        className="p-0.5 rounded-full hover:bg-blue-100 text-[#034ea1] cursor-pointer"
                      >
                        <X size={11} />
                      </button>
                    </span>
                  ))}
                  {selectedRecipients.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRecipients([]);
                        setPreview(null);
                      }}
                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 px-1.5 cursor-pointer"
                    >
                      Xóa tất cả
                    </button>
                  )}
                </div>
              )}

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="p-2 border-b border-slate-100 flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                    <input
                      type="text"
                      aria-label="Tìm sinh viên hoặc giảng viên"
                      value={pickerQuery}
                      onChange={e => setPickerQuery(e.target.value)}
                      placeholder="Tìm tên, MSSV hoặc email..."
                      className="w-full pl-7 pr-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-[#034ea1] focus:bg-white"
                    />
                  </div>
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 text-[11px] font-semibold shrink-0">
                    {[
                      ['all', `Tất cả (${(candidates?.lecturers.length || 0) + (candidates?.students.length || 0)})`],
                      ['lecturer', `GV (${candidates?.lecturers.length || 0})`],
                      ['student', `SV (${candidates?.students.length || 0})`],
                    ].map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setPickerRole(key as 'all' | 'lecturer' | 'student')}
                        className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                          pickerRole === key ? 'bg-white text-[#034ea1] shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
                  {loadingCandidates ? (
                    <div className="py-5 text-center text-xs text-slate-400">Đang tải...</div>
                  ) : filteredCandidates.length === 0 ? (
                    <div className="py-5 text-center text-xs text-slate-400">Không có kết quả phù hợp.</div>
                  ) : (
                    filteredCandidates.slice(0, 80).map(person => {
                      const checked = selectedEmailSet.has(person.email.toLowerCase());
                      return (
                        <label
                          key={person.email}
                          className={`px-3 py-1.5 flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors ${
                            checked ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleRecipient(person)}
                              className="rounded border-slate-300 text-[#034ea1] focus:ring-[#034ea1]"
                            />
                            <span className="font-semibold text-slate-800 truncate">{person.name}</span>
                            {person.studentId && <span className="text-slate-400 font-mono text-[11px]">{person.studentId}</span>}
                            <span className="text-slate-400 text-[11px] truncate">{person.email}</span>
                          </div>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                              person.role === 'lecturer' ? 'bg-blue-50 text-[#034ea1]' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {person.role === 'lecturer' ? 'GV' : 'SV'}
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="grid gap-3">
            <FormField label="Tiêu đề thông báo">
              <input
                name="subject"
                className={academicInput}
                required
                maxLength={300}
                placeholder="Nhập tiêu đề..."
              />
            </FormField>

            <FormField label="Nội dung thông báo">
              <textarea
                name="body"
                className={academicInput}
                required
                rows={3}
                maxLength={10000}
                placeholder="Nhập nội dung..."
              />
            </FormField>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="w-56">
              <FormField label="Phương thức gửi">
                <select name="deliveryMode" className={academicInput}>
                  <option value="website_only">Chỉ Website</option>
                  <option value="website_and_email">Website + Email</option>
                </select>
              </FormField>
            </div>
            <Button
              type="submit"
              variant="primary"
              disabled={busy || c.status !== 'active' || (audience === 'custom' && selectedRecipients.length === 0)}
            >
              Xem trước người nhận
            </Button>
          </div>
        </form>

        {preview && (
          <div className="border border-blue-200 bg-[#f0f7ff]/70 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={16} className="text-[#034ea1]" />
                <h4 className="font-bold text-xs text-slate-900">
                  Kiểm tra trước khi gửi · <span className="text-[#034ea1]">{preview.recipients.length} người nhận</span>
                </h4>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-[#034ea1]">
                {preview.deliveryMode === 'website_and_email' ? 'Website + Email' : 'Chỉ Website'}
              </span>
            </div>

            <div className="max-h-40 overflow-y-auto bg-white border border-blue-100/80 rounded-lg divide-y divide-slate-100">
              {preview.recipients.map((r: any) => (
                <div key={r.email} className="px-3 py-1.5 flex items-center justify-between text-xs">
                  <div className="truncate">
                    <span className="font-semibold text-slate-800">{r.name}</span>
                    <span className="text-slate-400 ml-2 font-mono text-[11px]">{r.email}</span>
                  </div>
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                    r.role === 'lecturer' ? 'bg-blue-50 text-[#034ea1]' : 'bg-slate-100 text-slate-600'
                  }`}>
                    {r.role === 'lecturer' ? 'GV' : 'SV'}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => setPreview(null)}>
                Hủy xem trước
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={busy || c.status !== 'active' || !preview.recipients.length}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const r = await academicApi(token, `/api/admin/announcement-previews/${preview.id}/apply`, 'POST');
                    toast.success(`Đã tạo thông báo thành công cho ${r.created} người nhận.`);
                    setPreview(null);
                    formRef.current?.reset();
                    setListRefresh(n => n + 1);
                  } catch (e: any) {
                    toast.error(e.message || 'Lỗi gửi thông báo.');
                    setPreview(null);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Xác nhận gửi thông báo
              </Button>
            </div>
          </div>
        )}
      </section>

      <CampaignNotificationList token={token} campaignId={c.id} refreshSignal={listRefresh} />

      {campaign && onCampaignSaved && (
        <AutoNotificationDialog
          open={settingsOpen}
          onClose={closeSettings}
          token={token}
          campaign={campaign}
          onSaved={async () => {
            await onCampaignSaved();
            setListRefresh(n => n + 1);
          }}
        />
      )}
    </div>
  );
}
