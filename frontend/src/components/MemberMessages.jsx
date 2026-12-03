import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Heart, MessageCircle, Search, Send, Volume2, VolumeX, ArrowLeft, MoreHorizontal, ShieldBan, Flag, X } from 'lucide-react';
import { useTimer } from '@/context/TimerContext';
import AccessibleDialog from '@/components/a11y/AccessibleDialog';
import { useSprintRoom } from '@/contexts/SprintRoomContext';
import {
  addFavorite, blockMember, createConversation, getBlocks, getConversationMessages, getConversations, getFavorites, markConversationRead,
  muteConversation, searchMembers, sendConversationMessage, unmuteConversation, list,
  isFocusHeldError, removeFavorite, reportConversation, unblockMember,
} from '@/lib/memberMessages';

const nameOf = (person) => person?.display_name || person?.name || person?.full_name || person?.email || 'Member';
const initials = (person) => nameOf(person).split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
const timeLabel = (value) => value ? new Date(value).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const personId = (person) => person?.user_id || person?.id || person?.member_id;
const favoriteIds = (data) => new Set(list(data, 'members').map((item) => String(personId(item) || item)));

function SafetyDialog({ mode, member, onClose, onBlock, onReport, reportSent, reason, setReason, details, setDetails, surface, muted }) {
  const title = mode === 'report' ? 'Report conversation' : 'Block member?';
  return <AccessibleDialog
    open
    onOpenChange={(next) => { if (!next) onClose(); }}
    title={title}
    overlayClassName="fixed inset-0 z-50 flex items-center justify-center bg-black/20 p-4"
    className={`w-full max-w-md rounded-2xl border p-5 ${surface}`}
  >
      <div className="flex items-start justify-between"><h2 className="font-semibold">{title}</h2><button type="button" onClick={onClose} aria-label="Close dialog"><X size={18}/></button></div>
      {mode === 'block' ? <><p className={`mt-3 text-sm ${muted}`}>You and {nameOf(member)} cannot message each other, and this conversation will leave your inbox.</p><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-lg px-3 py-2 text-sm">Cancel</button><button type="button" onClick={onBlock} className="rounded-lg bg-app-action px-3 py-2 text-sm text-[var(--app-on-action)]" data-testid="button-confirm-block">Block member</button></div></> :
      reportSent ? <><p className={`mt-4 text-sm ${muted}`}>Thanks. Your report was received and will be reviewed privately.</p><button type="button" onClick={onClose} className="mt-5 rounded-lg bg-app-action px-3 py-2 text-sm">Done</button></> :
      <form onSubmit={onReport} className="mt-4 space-y-4" data-testid="dialog-report-conversation"><fieldset><legend className="text-sm font-medium">Reason</legend><select value={reason} onChange={(event) => setReason(event.target.value)} data-testid="select-report-reason" className="mt-2 w-full rounded-lg border bg-transparent p-2"><option value="spam">Spam</option><option value="harassment">Harassment</option><option value="inappropriate">Inappropriate content</option><option value="other">Other</option></select></fieldset><label className="block text-sm font-medium">Details <textarea value={details} maxLength={1000} onChange={(event) => setDetails(event.target.value)} data-testid="input-report-details" className="mt-1 min-h-24 w-full rounded-lg border bg-transparent p-2" /></label><div className="flex justify-end"><button type="submit" className="rounded-lg bg-app-action px-3 py-2 text-sm text-[var(--app-on-action)]" data-testid="button-submit-report">Send report</button></div></form>}
  </AccessibleDialog>;
}

export default function MemberMessages({ isDarkMode, user, initialRecipient = null }) {
  const { isTimerRunning, timerPhase } = useTimer();
  const { active: roomActive, phase: roomPhase } = useSprintRoom();
  const activeFocus = (isTimerRunning && timerPhase === 'execution')
    || (roomActive && !['break', 'recovery', 'closed', 'inactive'].includes(roomPhase));
  const [conversations, setConversations] = useState([]);
  const [directory, setDirectory] = useState([]);
  const [selected, setSelected] = useState(null);
  const [messages, setMessages] = useState([]);
  const [query, setQuery] = useState('');
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(false);
  const [inboxReady, setInboxReady] = useState(false);
  const initialOpened = useRef(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [searching, setSearching] = useState(false);
  const [favorites, setFavorites] = useState(new Set());
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [blockedIds, setBlockedIds] = useState(new Set());
  const [blockedMembers, setBlockedMembers] = useState([]);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [safetyDialog, setSafetyDialog] = useState(null);
  const [reportReason, setReportReason] = useState('spam');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSent, setReportSent] = useState(false);
  const [serverHeld, setServerHeld] = useState(false);
  useEffect(() => {
    if (activeFocus || serverHeld) initialOpened.current = null;
  }, [activeFocus, serverHeld]);
  const inboxGeneration = useRef(0);
  const searchGeneration = useRef(0);
  const inboxController = useRef(null);

  const surface = isDarkMode ? 'bg-[#292a2d] border-[#3c4043]' : 'bg-[var(--surface)] border-[var(--border-light)]';
  const muted = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const refresh = useCallback(async () => {
    if (activeFocus) return;
    const requestGeneration = ++inboxGeneration.current;
    inboxController.current?.abort();
    const controller = new AbortController();
    inboxController.current = controller;
    setLoading(true); setError('');
    try {
      const data = await getConversations({ signal: controller.signal });
      if (requestGeneration !== inboxGeneration.current || controller.signal.aborted) return;
      if (data?.focus_held) {
        inboxGeneration.current += 1;
        setServerHeld(true); setConversations([]); setSelected(null); setMessages([]); setDirectory([]); setBody('');
        setLoading(false);
        return;
      }
      const favoritesData = await getFavorites({ signal: controller.signal });
      if (requestGeneration !== inboxGeneration.current || controller.signal.aborted) return;
      const blocksData = await getBlocks({ signal: controller.signal });
      if (requestGeneration !== inboxGeneration.current || controller.signal.aborted) return;
      const loadedBlockedIds = new Set(list(blocksData, 'members').map((item) => String(personId(item) || item)));
      setBlockedIds(loadedBlockedIds);
      setBlockedMembers(list(blocksData, 'members'));
      const loadedFavoriteIds = favoriteIds(favoritesData);
      setFavorites(loadedFavoriteIds);
      setServerHeld(false);
      setConversations(list(data, 'conversations').map((row) => ({
        ...row,
        is_favorite: row.is_favorite || loadedFavoriteIds.has(String(personId(row.member))),
        is_blocked: loadedBlockedIds.has(String(personId(row.member))),
      })).sort((a, b) => Number(b.is_favorite) - Number(a.is_favorite)));
    } catch (e) {
      if (controller.signal.aborted) return;
      if (isFocusHeldError(e)) {
        inboxGeneration.current += 1;
        setServerHeld(true); setConversations([]); setSelected(null); setMessages([]); setDirectory([]); setBody('');
      } else if (requestGeneration === inboxGeneration.current) setError(e.message || 'Messages are unavailable right now.');
    } finally {
      if (!controller.signal.aborted && requestGeneration === inboxGeneration.current) {
        setLoading(false);
        setInboxReady(true);
      }
    }
  }, [activeFocus]);
  useEffect(() => { refresh(); }, [refresh]);
  // Do not leave a previously opened conversation in memory while focus starts.
  // This also prevents a focus-mode route switch from briefly painting stale data.
  useEffect(() => {
    if (activeFocus) {
      inboxGeneration.current += 1;
      searchGeneration.current += 1;
      inboxController.current?.abort();
      setConversations([]);
      setSelected(null);
      setMessages([]);
      setDirectory([]);
      setBody('');
      setServerHeld(true);
      setSafetyOpen(false);
      setSafetyDialog(null);
    } else {
      setServerHeld(false);
    }
  }, [activeFocus]);

  useEffect(() => {
    const requestGeneration = ++searchGeneration.current;
    if (!query.trim() || activeFocus) { setDirectory([]); return undefined; }
    const controller = new AbortController();
    const handle = setTimeout(async () => {
      setSearching(true);
      try {
        const data = await searchMembers(query.trim(), { signal: controller.signal });
        if (requestGeneration === searchGeneration.current) setDirectory(list(data, 'members'));
      } catch (e) {
        if (!controller.signal.aborted && requestGeneration === searchGeneration.current) {
          if (isFocusHeldError(e)) setServerHeld(true);
          setDirectory([]);
        }
      }
      finally { setSearching(false); }
    }, 250);
    return () => { clearTimeout(handle); controller.abort(); };
  }, [query, activeFocus]);

  const openConversation = async (conversation) => {
    if (activeFocus) return;
    const requestGeneration = ++inboxGeneration.current;
    inboxController.current?.abort();
    const controller = new AbortController();
    setSelected(conversation); setError('');
    try {
      const data = await getConversationMessages(conversation.conversation_id, { signal: controller.signal });
      if (requestGeneration !== inboxGeneration.current) return;
      if (data?.focus_held) {
        inboxGeneration.current += 1;
        controller.abort();
        setServerHeld(true); setConversations([]); setSelected(null); setMessages([]); setDirectory([]); setBody('');
        return;
      }
      setMessages(list(data, 'messages'));
      setSelected(conversation);
      setConversations((items) => items.map((item) => item.conversation_id === conversation.conversation_id ? { ...item, unread_count: 0 } : item));
      const readResult = await markConversationRead(conversation.conversation_id);
      if (readResult?.focus_held) {
        inboxGeneration.current += 1;
        controller.abort();
        setServerHeld(true); setConversations([]); setSelected(null); setMessages([]); setDirectory([]); setBody('');
      }
    } catch (e) {
      if (controller.signal.aborted || requestGeneration !== inboxGeneration.current) return;
      if (isFocusHeldError(e)) {
        setServerHeld(true); setConversations([]); setSelected(null); setMessages([]); setDirectory([]); setBody('');
      } else setError(e.message || 'Could not open this conversation.');
    }
  };
  const startConversation = (member) => {
    inboxGeneration.current += 1;
    inboxController.current?.abort();
    setSelected({ conversation_id: null, recipient_user_id: member.user_id || member.id, member, messages: [] });
    setMessages([]);
    setQuery('');
    setDirectory([]);
  };
  useEffect(() => {
    const id = initialRecipient?.user_id;
    if (!id || !inboxReady || loading || activeFocus || serverHeld || initialOpened.current === id) return;
    initialOpened.current = id;
    const existing = conversations.find((row) => String(row.member?.user_id) === String(id)
      || row.participant_ids?.includes(id));
    if (existing) openConversation(existing);
    else startConversation(initialRecipient);
    // Both paths keep the existing focus-safe server reads and send handler.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRecipient, inboxReady, loading, activeFocus, serverHeld, conversations]);
  const toggleFavorite = async (event, member) => {
    event.stopPropagation();
    if (activeFocus || !member) return;
    const rawId = personId(member);
    if (!rawId || favoriteBusy) return;
    const id = String(rawId);
    const wasFavorite = favorites.has(id) || member.is_favorite === true;
    const next = new Set(favorites);
    wasFavorite ? next.delete(id) : next.add(id);
    const previousDirectory = directory;
    const previousConversations = conversations;
    const previousSelected = selected;
    const patch = (person) => person && String(personId(person)) === id ? { ...person, is_favorite: !wasFavorite } : person;
    setFavorites(next);
    setDirectory((rows) => rows.map(patch).sort((a, b) => Number(b.is_favorite) - Number(a.is_favorite)));
    setConversations((rows) => rows.map((row) => String(personId(row.member)) === id ? { ...row, is_favorite: !wasFavorite, member: patch(row.member) } : row).sort((a, b) => Number(b.is_favorite) - Number(a.is_favorite)));
    setSelected((current) => current && String(personId(current.member)) === id ? { ...current, member: patch(current.member), is_favorite: !wasFavorite } : current);
    setFavoriteBusy(true);
    try {
      if (wasFavorite) await removeFavorite(id);
      else await addFavorite(id);
    } catch (error) {
      setFavorites(new Set(favorites));
      setDirectory(previousDirectory);
      setConversations(previousConversations);
      setSelected(previousSelected);
      setError(error.message || 'Could not update favorites.');
    } finally {
      setFavoriteBusy(false);
    }
  };
  const closeSafety = () => { setSafetyOpen(false); setSafetyDialog(null); setReportSent(false); setReportDetails(''); };
  const confirmBlock = async () => {
    if (!selected?.member) return;
    const id = String(personId(selected.member));
    try {
      await blockMember(id);
      setBlockedIds((items) => new Set(items).add(id));
      setBlockedMembers((items) => [...items, selected.member]);
      setConversations((items) => items.filter((item) => String(personId(item.member)) !== id));
      setDirectory((items) => items.filter((item) => String(personId(item)) !== id));
      setSelected(null); setMessages([]); setBody(''); closeSafety();
    } catch (e) {
      setError(e.status === 403 ? 'This member cannot be blocked right now.' : e.status === 429 ? `Please wait a moment before trying again${e.retryAfterSeconds ? ` (${e.retryAfterSeconds}s)` : ''}.` : e.message || 'Could not block this member.');
    }
  };
  const submitReport = async (event) => {
    event.preventDefault();
    if (!selected?.conversation_id) return;
    try {
      await reportConversation(selected.conversation_id, { reason: reportReason, details: reportDetails.trim().slice(0, 1000) });
      setReportSent(true);
    } catch (e) {
      setError(e.status === 403 ? 'This conversation cannot be reported right now.' : e.status === 429 ? 'Please wait a moment before sending another report.' : e.message || 'Could not send the report.');
    }
  };
  const send = async (event) => {
    event.preventDefault();
    if (!body.trim() || sending || !selected?.member && !selected?.conversation_id) return;
    const sendGeneration = inboxGeneration.current;
    setSending(true);
    try {
      let conversation = selected;
      if (!conversation.conversation_id) {
        const created = await createConversation(selected.recipient_user_id);
        conversation = { ...created, member: created.member || selected.member };
        if (activeFocus || sendGeneration !== inboxGeneration.current) return;
        setSelected(conversation);
        setConversations((items) => [conversation, ...items.filter((item) => item.conversation_id !== conversation.conversation_id)]);
      }
      const sent = await sendConversationMessage(conversation.conversation_id, body.trim());
      if (activeFocus || sendGeneration !== inboxGeneration.current) return;
      if (isFocusHeldError(sent)) return;
      setMessages((items) => [...items, sent.message || sent]);
      setBody('');
      await refresh();
    } catch (e) {
      if (isFocusHeldError(e)) {
        inboxGeneration.current += 1; setServerHeld(true); setConversations([]); setSelected(null); setMessages([]); setDirectory([]); setBody('');
      } else setError(e.message || 'Could not send that message.');
    }
    finally { setSending(false); }
  };
  const toggleMute = async () => {
    if (!selected?.conversation_id) return;
    const muted = !selected.muted;
    try {
      if (muted) await muteConversation(selected.conversation_id);
      else await unmuteConversation(selected.conversation_id);
      setSelected({ ...selected, muted });
      setConversations((items) => items.map((item) => item.conversation_id === selected.conversation_id ? { ...item, muted } : item));
    } catch (e) { setError(e.message || 'Could not update mute settings.'); }
  };
  const other = selected?.member;
  const totalUnread = useMemo(() => conversations.reduce((sum, item) => sum + Number(item.unread_count || 0), 0), [conversations]);
  const probeMessages = () => {
    if (activeFocus) return;
    inboxGeneration.current += 1;
    setServerHeld(false);
    refresh();
  };

  if (activeFocus || serverHeld) return (
    <div className={`max-w-4xl mx-auto rounded-3xl border p-8 sm:p-12 ${surface}`} data-testid="messages-focus-held">
      <div className="w-12 h-12 rounded-2xl bg-[var(--app-action-dim)] text-app-action flex items-center justify-center mb-6"><MessageCircle /></div>
      <p className="text-xs uppercase tracking-[0.2em] font-semibold text-app-action mb-3">Messages held</p>
      <h1 className={`text-3xl font-semibold ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>Stay with the work in front of you.</h1>
      <p className={`mt-3 max-w-lg leading-7 ${muted}`}>Member messages are held during active focus. Nothing new will appear, notify you, or pull you out of your sprint. We’ll bring the queue in when recovery starts.</p>
      <div className={`mt-8 rounded-2xl p-4 text-sm ${isDarkMode ? 'bg-[#202124]' : 'bg-[var(--section-tint)]'}`}>Your inbox is intentionally quiet until your next recovery break.</div>
      {!activeFocus && <button onClick={probeMessages} className="mt-4 text-sm font-semibold text-app-action hover:underline" data-testid="button-probe-messages">Check messages when ready</button>}
    </div>
  );

  const favoriteButton = (member, context) => {
    const id = personId(member);
    const active = favorites.has(id) || member?.is_favorite;
    const label = `${active ? 'Remove' : 'Add'} ${nameOf(member)} to favorites`;
    return <>{<button type="button" onClick={(event) => toggleFavorite(event, member)} disabled={!id || favoriteBusy} aria-label={label} data-testid={`favorite-${context}-${id}`} className={`p-2 rounded-full transition-colors ${active ? 'text-app-action' : muted} hover:bg-[var(--section-tint)] disabled:opacity-50`}><Heart size={17} fill={active ? 'currentColor' : 'none'} strokeWidth={active ? 2.2 : 1.7}/></button>}{context === 'selected' && selected?.conversation_id && <div className="relative"><button type="button" onClick={() => setSafetyOpen((open) => !open)} aria-label="Conversation safety options" className={`p-2 rounded-full ${muted} hover:bg-[var(--section-tint)]`} data-testid="button-safety-menu"><MoreHorizontal size={18}/></button>{safetyOpen && <div className="absolute right-0 top-10 z-20 w-48 rounded-xl border bg-[var(--surface)] p-1 shadow-lg"><button type="button" className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-[var(--section-tint)]" onClick={() => { setSafetyDialog(blockedIds.has(String(id)) ? 'unblock' : 'block'); setSafetyOpen(false); }}><ShieldBan size={16}/>{blockedIds.has(String(id)) ? 'Unblock member' : 'Block member'}</button><button type="button" className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-[var(--section-tint)]" onClick={() => { setSafetyDialog('report'); setSafetyOpen(false); }}><Flag size={16}/>Report conversation</button></div>}</div>}</>;
  };

  return (
    <div className="max-w-6xl mx-auto" data-testid="member-messages">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div><p className="text-xs uppercase tracking-[0.2em] font-semibold text-app-action">Member messages</p><h1 className={`text-3xl font-semibold mt-2 ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>A quiet way to stay connected.</h1><p className={`mt-2 ${muted}`}>Keep encouragement close without letting it compete with your focus.</p></div>
        {totalUnread > 0 && <span className="text-sm px-3 py-1.5 rounded-full bg-[var(--app-action-dim)] text-app-action">{totalUnread} waiting</span>}
      </div>
      {error && <div className="mb-4 rounded-xl bg-status-error/10 text-[var(--status-error)] p-3 text-sm" data-testid="messages-error">{error}</div>}
      {blockedMembers.length > 0 && <details className="mb-4 rounded-xl border p-3 text-sm"><summary className="cursor-pointer font-medium">Blocked members ({blockedMembers.length})</summary><div className="mt-2 space-y-2">{blockedMembers.map((member) => <div key={personId(member)} className="flex items-center justify-between gap-3"><span>{nameOf(member)}</span><button type="button" className="text-app-action" aria-label={`Unblock ${nameOf(member)}`} data-testid={`button-unblock-${personId(member)}`} onClick={async () => { try { await unblockMember(personId(member)); setBlockedIds((ids) => { const next = new Set(ids); next.delete(String(personId(member))); return next; }); setBlockedMembers((items) => items.filter((item) => String(personId(item)) !== String(personId(member)))); } catch (e) { setError(e.status === 429 ? 'Please wait a moment before trying again.' : 'Could not unblock this member.'); } }}>Unblock</button></div>)}</div></details>}
      <div className={`grid lg:grid-cols-[320px_1fr] min-h-[560px] rounded-3xl border overflow-hidden ${surface}`}>
        <aside className={`border-r ${isDarkMode ? 'border-[#3c4043]' : 'border-[var(--border-light)]'} p-4`}>
          <label className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 ${isDarkMode ? 'border-[#3c4043]' : 'border-[var(--border-light)]'}`}><Search size={17} className={muted}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a member" className="bg-transparent outline-none w-full text-sm" data-testid="input-member-search"/></label>
           {query && <div className="mt-2 space-y-1">{searching ? <p className={`p-3 text-sm ${muted}`}>Looking for members…</p> : directory.length ? directory.map((member) => (<div key={member.id || member.user_id} className="w-full flex items-center gap-1 rounded-xl hover:bg-[var(--section-tint)]"><button type="button" onClick={() => startConversation(member)} className="flex flex-1 items-center gap-3 p-3 rounded-xl text-left" data-testid={`member-result-${member.id || member.user_id}`}><span className="w-9 h-9 rounded-full bg-[var(--section-tint)] flex items-center justify-center text-xs font-semibold">{initials(member)}</span><span className="text-sm font-medium flex-1">{nameOf(member)}</span></button>{favoriteButton(member, 'directory')}</div>)) : <p className={`p-3 text-sm ${muted}`}>No members found.</p>}</div>}
           <div className="mt-5 space-y-1">{loading ? [1,2,3].map((i) => <div key={i} className="h-16 rounded-xl bg-[var(--section-tint)] animate-pulse"/>) : conversations.map((conversation) => { const person = conversation.member; return <div key={conversation.conversation_id} className={`w-full flex items-center gap-1 rounded-xl ${selected?.conversation_id === conversation.conversation_id ? 'bg-[var(--section-tint)]' : 'hover:bg-[var(--section-tint)]'}`}><button type="button" onClick={() => openConversation(conversation)} className="flex flex-1 items-center gap-3 p-3 rounded-xl text-left" data-testid={`conversation-${conversation.conversation_id}`}><span className="w-9 h-9 rounded-full bg-[var(--app-action-dim)] text-app-action flex items-center justify-center text-xs font-semibold">{initials(person)}</span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold truncate">{nameOf(person)}</span><span className={`block text-xs truncate ${muted}`}>{conversation.last_message?.content || conversation.last_message?.body || 'Start a conversation'}</span></span>{conversation.unread_count > 0 && <span className="w-2 h-2 rounded-full bg-app-action"/>}</button>{favoriteButton(person, 'conversation')}</div>; })}</div>
          {!loading && !conversations.length && !query && <div className={`text-center p-6 mt-5 ${muted}`}><MessageCircle className="mx-auto mb-3 opacity-50"/><p className="text-sm">Your inbox is clear.</p><p className="text-xs mt-1">Find someone above when you’re ready.</p></div>}
        </aside>
        <section className="flex flex-col min-h-[560px]">
          {selected ? <><div className={`flex items-center gap-3 p-5 border-b ${isDarkMode ? 'border-[#3c4043]' : 'border-[var(--border-light)]'}`}><button className="lg:hidden p-2 rounded-lg hover:bg-[var(--section-tint)]" onClick={() => setSelected(null)} data-testid="button-back-messages"><ArrowLeft size={18}/></button><span className="w-10 h-10 rounded-full bg-[var(--app-action-dim)] text-app-action flex items-center justify-center text-sm font-semibold">{initials(other)}</span><div className="flex-1"><h2 className="font-semibold">{nameOf(other)}</h2><p className={`text-xs ${muted}`}>Member conversation</p></div>{favoriteButton(other, 'selected')}{selected.conversation_id && <button onClick={toggleMute} className={`p-2 rounded-lg hover:bg-[var(--section-tint)] ${muted}`} aria-label={selected.muted ? 'Unmute conversation' : 'Mute conversation'} data-testid="button-toggle-mute">{selected.muted ? <VolumeX size={18}/> : <Volume2 size={18}/>}</button>}</div><div className="flex-1 p-5 space-y-3 overflow-y-auto">{messages.length ? messages.map((message, index) => { const mine = String(message.sender_user_id || message.sender_id || message.sender?.id || message.sender_user_id) === String(user?.user_id); return <div key={message.message_id || index} className={`flex ${mine ? 'justify-end' : 'justify-start'}`} data-testid={`message-${message.message_id || index}`}><div className={`max-w-[78%] rounded-2xl px-4 py-3 text-sm ${mine ? 'bg-app-action text-[var(--app-on-action)] rounded-br-md' : 'bg-[var(--section-tint)] rounded-bl-md'}`}><p>{message.content}</p><time className="block text-[10px] opacity-65 mt-1">{timeLabel(message.created_at || message.sent_at)}</time></div></div>; }) : <p className={`text-center text-sm ${muted} py-12`}>No messages yet. Say hello when it feels right.</p>}</div><form onSubmit={send} className={`p-4 border-t flex gap-2 ${isDarkMode ? 'border-[#3c4043]' : 'border-[var(--border-light)]'}`}><input value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a thoughtful note" className="flex-1 rounded-xl border px-4 py-3 bg-transparent outline-none focus:border-app-action" data-testid="input-message"/><button disabled={sending || !body.trim()} className="rounded-xl px-4 bg-app-action text-[var(--app-on-action)] disabled:opacity-40" data-testid="button-send-message"><Send size={18}/></button></form></> : <div className={`flex-1 flex flex-col items-center justify-center p-8 text-center ${muted}`}><MessageCircle size={34} className="mb-4 opacity-50"/><h2 className={`text-lg font-semibold ${isDarkMode ? 'text-white' : 'text-[var(--ink)]'}`}>Choose a conversation</h2><p className="text-sm mt-2 max-w-xs">Search for a member to send encouragement, context, or a quick check-in.</p></div>}
        </section>
      </div>
      {safetyDialog === 'block' && selected?.member && <SafetyDialog mode="block" member={selected.member} onClose={closeSafety} onBlock={confirmBlock} surface={surface} muted={muted}/>}
      {safetyDialog === 'report' && selected?.member && <SafetyDialog mode="report" member={selected.member} onClose={closeSafety} onReport={submitReport} reportSent={reportSent} reason={reportReason} setReason={setReportReason} details={reportDetails} setDetails={setReportDetails} surface={surface} muted={muted}/>}
    </div>
  );
}
