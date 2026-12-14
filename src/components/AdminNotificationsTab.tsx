import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Bell, Send, Trash2, Check, Loader2, Trophy, Users, 
  User as UserIcon, CheckCircle2, ChevronDown, Sparkles,
  Image as ImageIcon, Upload, X
} from 'lucide-react';
import { 
  Page, Tournament, User, AppNotification, NotificationType, NotificationAudience 
} from '../types';
import { db } from '../lib/firebase';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  setDoc,
  limit,
} from 'firebase/firestore';
import SafeImage from './SafeImage';
import { uploadOriginalImage, compressDataUrlIfHuge } from '../utils/imageCompressor';
import { buildChronoNotifId } from '../utils/notificationService';

interface AdminNotificationsTabProps {
  matches: Tournament[];
  users: User[];
  onPageChange: (page: Page, id?: string) => void;
}

export default function AdminNotificationsTab({ matches, users, onPageChange }: AdminNotificationsTabProps) {
  const [selectedAudience, setSelectedAudience] = useState<'all' | 'tournament' | 'custom'>('all');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const imageInputRef = React.useRef<HTMLInputElement>(null);
  const [selectedMatchId, setSelectedMatchId] = useState('');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [searchUserQuery, setSearchUserQuery] = useState('');

  const [isSending, setIsSending] = useState(false);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [historyNotifications, setHistoryNotifications] = useState<AppNotification[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  // Realtime subscription to sent notifications
  useEffect(() => {
    const q = query(
      collection(db, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(20)
    );

    const unsub = onSnapshot(q, (snapshot) => {
      const list = snapshot.docs.map(d => ({
        id: d.id,
        ...d.data()
      } as AppNotification));
      setHistoryNotifications(list);
    }, (err) => {
      console.warn('Notifications stream error:', err);
    });

    return () => unsub();
  }, []);

  const handleSendNotification = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorToast(null);
    
    if (!title.trim()) {
      setErrorToast('Please enter a notification title.');
      return;
    }
    if (!body.trim()) {
      setErrorToast('Please enter a notification message.');
      return;
    }

    if (selectedAudience === 'tournament' && !selectedMatchId) {
      setErrorToast('Please select a tournament / match.');
      return;
    }

    if (selectedAudience === 'custom' && !selectedUserId) {
      setErrorToast('Please select a custom user.');
      return;
    }

    setIsSending(true);

    try {
      const selectedMatch = matches.find(m => m.id === selectedMatchId);
      const selectedUser = users.find(u => u.id === selectedUserId);

      let notifType: NotificationType = 'alert';
      if (selectedAudience === 'tournament') {
        notifType = 'tournament';
      }

      let cleanImageUrl = imageUrl.trim();
      if (cleanImageUrl.startsWith('data:image')) {
        cleanImageUrl = await compressDataUrlIfHuge(cleanImageUrl, 220000, 960);
      }

      const nowMs = Date.now();
      const notifData: any = {
        title: title.trim(),
        message: body.trim(),
        type: notifType,
        audience: selectedAudience === 'tournament' ? 'match' : selectedAudience === 'custom' ? 'user' : 'all',
        createdAt: serverTimestamp(),
        createdAtMs: nowMs,
        readBy: []
      };

      if (cleanImageUrl) {
        notifData.imageUrl = cleanImageUrl;
      }

      if (selectedAudience === 'tournament' && selectedMatchId) {
        notifData.targetMatchId = selectedMatchId;
        notifData.targetMatchTitle = selectedMatch?.title || `Match #${selectedMatch?.matchNumber || ''}`;
        notifData.actionPage = Page.MATCH_DETAILS;
        notifData.actionText = 'View Match';
      }

      if (selectedAudience === 'custom' && selectedUserId) {
        notifData.targetUserId = selectedUserId;
        notifData.targetUsername = selectedUser?.username || selectedUser?.ign || 'Player';
      }

      const notifId = buildChronoNotifId('adm', nowMs);
      await setDoc(doc(db, 'notifications', notifId), notifData);

      setTitle('');
      setBody('');
      setImageUrl('');
      setSuccessToast('Notification sent successfully!');
      setTimeout(() => setSuccessToast(null), 3500);
    } catch (err: any) {
      console.error('Error sending notification:', err);
      setErrorToast('Failed to send notification: ' + (err?.message || 'Unknown error'));
    } finally {
      setIsSending(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingImage(true);
    setErrorToast(null);
    try {
      const uploaded = await uploadOriginalImage(file);
      const safeUrl = uploaded.startsWith('data:image')
        ? await compressDataUrlIfHuge(uploaded, 220000, 960)
        : uploaded;
      setImageUrl(safeUrl);
    } catch (err: any) {
      console.error('Notification image upload error:', err);
      setErrorToast(err?.message || 'Failed to upload image. Try another image or paste a URL.');
    } finally {
      setIsUploadingImage(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const handleDelete = async (id?: string) => {
    if (!id) return;
    try {
      await deleteDoc(doc(db, 'notifications', id));
    } catch (e) {
      console.error('Delete error:', e);
    }
  };

  const totalUsersCount = users.length || 0;
  const activeCount = users.filter((u) => Boolean(u.fcmEnabled || u.notificationsEnabled)).length;

  const filteredUsers = users.filter(u => 
    !searchUserQuery ||
    u.username?.toLowerCase().includes(searchUserQuery.toLowerCase()) ||
    u.ign?.toLowerCase().includes(searchUserQuery.toLowerCase()) ||
    u.email?.toLowerCase().includes(searchUserQuery.toLowerCase()) ||
    u.phone?.includes(searchUserQuery)
  );

  return (
    <div className="space-y-6">
      {/* Toast Alert */}
      <AnimatePresence>
        {successToast && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            className="p-3.5 bg-emerald-600/90 text-white rounded-2xl text-xs font-black uppercase tracking-wider flex items-center justify-between shadow-lg backdrop-blur-sm"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 size={16} />
              <span>{successToast}</span>
            </div>
            <button onClick={() => setSuccessToast(null)} className="text-white/80 hover:text-white font-bold">&times;</button>
          </motion.div>
        )}
        {errorToast && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            className="p-3.5 bg-red-600/90 text-white rounded-2xl text-xs font-bold flex items-center justify-between shadow-lg backdrop-blur-sm"
          >
            <span>{errorToast}</span>
            <button onClick={() => setErrorToast(null)} className="text-white/80 hover:text-white font-bold">&times;</button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Target Audience Pill Selector */}
      <div className="grid grid-cols-3 gap-2.5">
        {/* ALL USERS BUTTON */}
        <button
          type="button"
          onClick={() => setSelectedAudience('all')}
          className={`py-3 px-3 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 shadow-md active:scale-95 ${
            selectedAudience === 'all'
              ? 'bg-[#9333ea] text-white shadow-purple-900/50 ring-1 ring-purple-400'
              : 'bg-[#0e0e11] hover:bg-[#15151a] text-neutral-400 border border-neutral-800/80'
          }`}
        >
          <span>📢</span>
          <span className="truncate">ALL USERS</span>
        </button>

        {/* TOURNAMENT BUTTON */}
        <button
          type="button"
          onClick={() => setSelectedAudience('tournament')}
          className={`py-3 px-3 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 shadow-md active:scale-95 ${
            selectedAudience === 'tournament'
              ? 'bg-[#9333ea] text-white shadow-purple-900/50 ring-1 ring-purple-400'
              : 'bg-[#0e0e11] hover:bg-[#15151a] text-neutral-400 border border-neutral-800/80'
          }`}
        >
          <span>🏆</span>
          <span className="truncate">TOURNAMENT</span>
        </button>

        {/* CUSTOM BUTTON */}
        <button
          type="button"
          onClick={() => setSelectedAudience('custom')}
          className={`py-3 px-3 rounded-2xl text-[11px] font-black uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 shadow-md active:scale-95 ${
            selectedAudience === 'custom'
              ? 'bg-[#9333ea] text-white shadow-purple-900/50 ring-1 ring-purple-400'
              : 'bg-[#0e0e11] hover:bg-[#15151a] text-neutral-400 border border-neutral-800/80'
          }`}
        >
          <span>👤</span>
          <span className="truncate">CUSTOM</span>
        </button>
      </div>

      {/* Dynamic Selector for Tournament Mode */}
      {selectedAudience === 'tournament' && (
        <motion.div 
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className="space-y-2 pt-1"
        >
          <label className="text-[10px] font-black uppercase tracking-widest text-neutral-500 block">
            SELECT TOURNAMENT
          </label>
          <select
            value={selectedMatchId}
            onChange={(e) => setSelectedMatchId(e.target.value)}
            className="w-full bg-[#0a0a0d] border border-neutral-800 rounded-2xl px-4 py-3.5 text-xs font-bold text-white outline-none focus:border-purple-500 transition-colors"
          >
            <option value="">-- Choose Joined Match --</option>
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                #{m.matchNumber || m.id.slice(0, 4)} • {m.title} ({m.section} - {m.playersCount || 0} Joined)
              </option>
            ))}
          </select>
        </motion.div>
      )}

      {/* Dynamic Selector for Custom User Mode */}
      {selectedAudience === 'custom' && (
        <motion.div 
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          exit={{ opacity: 0, height: 0 }}
          className="space-y-2.5 pt-1"
        >
          <label className="text-[10px] font-black uppercase tracking-widest text-neutral-500 block">
            SELECT TARGET USER
          </label>
          <input
            type="text"
            placeholder="Search player username, IGN or phone..."
            value={searchUserQuery}
            onChange={(e) => setSearchUserQuery(e.target.value)}
            className="w-full bg-[#0a0a0d] border border-neutral-800 rounded-2xl px-4 py-3 text-xs text-white placeholder-neutral-600 outline-none focus:border-purple-500 transition-colors"
          />
          <div className="max-h-36 overflow-y-auto no-scrollbar space-y-1 bg-[#0a0a0d] p-2 rounded-2xl border border-neutral-800/80">
            {filteredUsers.length === 0 ? (
              <p className="text-[10px] text-neutral-500 py-2 text-center">No users matching search</p>
            ) : (
              filteredUsers.slice(0, 10).map((u) => {
                const isSelected = selectedUserId === u.id;
                return (
                  <div
                    key={u.id}
                    onClick={() => setSelectedUserId(u.id!)}
                    className={`px-3 py-2 rounded-xl text-xs cursor-pointer flex items-center justify-between transition-all ${
                      isSelected
                        ? 'bg-purple-600/20 border border-purple-500 text-white font-bold'
                        : 'text-neutral-400 hover:bg-neutral-900/80'
                    }`}
                  >
                    <span className="truncate text-[11px]">{u.username} {u.ign ? `(IGN: ${u.ign})` : ''}</span>
                    {isSelected && <Check size={14} className="text-purple-400" />}
                  </div>
                );
              })
            )}
          </div>
        </motion.div>
      )}

      {/* Notification Title & Body Form */}
      <div className="space-y-4">
        {/* Title */}
        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest text-neutral-500 block">
            TITLE
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Notification title..."
            className="w-full bg-[#0a0a0d] border border-neutral-800/90 rounded-2xl px-4 py-3.5 text-xs font-semibold text-white placeholder-neutral-600 outline-none focus:border-purple-500 transition-colors"
          />
        </div>

        {/* Body */}
        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest text-neutral-500 block">
            BODY
          </label>
          <textarea
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Notification message..."
            className="w-full bg-[#0a0a0d] border border-neutral-800/90 rounded-2xl px-4 py-3.5 text-xs text-white placeholder-neutral-600 outline-none focus:border-purple-500 transition-colors leading-relaxed resize-none"
          />
        </div>

        {/* Optional Image Attachment */}
        <div className="space-y-2 p-4 bg-[#0a0a0d] border border-neutral-800/90 rounded-2xl">
          <div className="flex items-center justify-between">
            <label className="text-[10px] font-black uppercase tracking-widest text-purple-400 flex items-center gap-1.5">
              <ImageIcon size={13} /> Notification Image (Optional)
            </label>
            {imageUrl && (
              <button
                type="button"
                onClick={() => setImageUrl('')}
                className="text-[10px] font-bold text-red-400 hover:text-red-300 flex items-center gap-1"
              >
                <X size={12} /> Remove
              </button>
            )}
          </div>

          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="hidden"
          />

          {imageUrl && (
            <div className="relative aspect-video w-full rounded-xl overflow-hidden border border-white/10 bg-black">
              <SafeImage src={imageUrl} alt="Notification preview" className="w-full h-full object-cover" />
            </div>
          )}

          <div className="flex gap-2">
            <input
              type="text"
              value={imageUrl.startsWith('data:') ? '' : imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder={imageUrl.startsWith('data:') ? 'Uploaded image ready' : 'Paste image URL (https://...) or upload'}
              className="flex-1 h-10 bg-[#050507] border border-neutral-800 rounded-xl px-3 text-xs text-white placeholder-neutral-600 outline-none focus:border-purple-500"
            />
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              disabled={isUploadingImage || isSending}
              className="px-3.5 h-10 bg-purple-600/20 hover:bg-purple-600/35 border border-purple-500/40 text-purple-300 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 shrink-0 disabled:opacity-50"
            >
              {isUploadingImage ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
              <span>{isUploadingImage ? 'Uploading...' : 'Upload'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Send Notification Button */}
      <button
        type="button"
        onClick={() => handleSendNotification()}
        disabled={isSending}
        className="w-full py-4 bg-[#7e22ce] hover:bg-[#9333ea] active:bg-[#6b21a8] text-white rounded-2xl text-xs font-black uppercase tracking-widest shadow-lg shadow-purple-950/60 flex items-center justify-center gap-2 transition-all active:scale-[0.99] disabled:opacity-50"
      >
        {isSending ? (
          <>
            <Loader2 size={16} className="animate-spin" />
            <span>SENDING...</span>
          </>
        ) : (
          <>
            <Send size={15} className="-rotate-12 mb-0.5" />
            <span>SEND NOTIFICATION</span>
          </>
        )}
      </button>

      {/* Notification Stats Card */}
      <div className="p-5 bg-[#0a0a0d] border border-neutral-800/90 rounded-3xl space-y-4 shadow-xl">
        <div className="flex items-center gap-2">
          <Bell size={15} className="text-purple-400" />
          <h4 className="text-[10px] font-black uppercase tracking-widest text-neutral-400">
            NOTIFICATION STATS
          </h4>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {/* Box 1: FCM ENABLED / ACTIVE */}
          <div className="p-4 bg-[#050507] border border-neutral-800/70 rounded-2xl space-y-1">
            <p className="text-[9px] font-black uppercase tracking-widest text-neutral-500">
              FCM ENABLED
            </p>
            <p className="text-2xl font-black italic text-emerald-400">
              {activeCount}
            </p>
          </div>

          {/* Box 2: TOTAL USERS */}
          <div className="p-4 bg-[#050507] border border-neutral-800/70 rounded-2xl space-y-1">
            <p className="text-[9px] font-black uppercase tracking-widest text-neutral-500">
              TOTAL USERS
            </p>
            <p className="text-2xl font-black italic text-white">
              {totalUsersCount}
            </p>
          </div>
        </div>
      </div>

      {/* Sent History Toggle (Optional sleek toggle) */}
      {historyNotifications.length > 0 && (
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowHistory(!showHistory)}
            className="w-full py-2.5 px-4 bg-neutral-950 border border-neutral-900 rounded-2xl text-[10px] font-black uppercase tracking-widest text-neutral-500 hover:text-neutral-300 flex items-center justify-between transition-colors"
          >
            <span>Recent Sent History ({historyNotifications.length})</span>
            <ChevronDown size={14} className={`transform transition-transform ${showHistory ? 'rotate-180' : ''}`} />
          </button>

          {showHistory && (
            <motion.div 
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-2 space-y-2"
            >
              {historyNotifications.map((notif) => (
                <div
                  key={notif.id}
                  className="p-3 bg-[#0a0a0d] border border-neutral-900 rounded-2xl flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    {notif.imageUrl && (
                      <div className="mb-2 aspect-video w-28 rounded-lg overflow-hidden border border-white/10 bg-black">
                        <SafeImage src={notif.imageUrl} alt={notif.title} className="w-full h-full object-cover" />
                      </div>
                    )}
                    <p className="font-bold text-white text-[11px] truncate">{notif.title}</p>
                    <p className="text-[10px] text-neutral-400 truncate mt-0.5">{notif.message}</p>
                    <span className="text-[8px] text-neutral-600 font-bold uppercase mt-1 block">
                      Target: {notif.audience}
                    </span>
                  </div>
                  <button
                    onClick={() => handleDelete(notif.id)}
                    className="p-1.5 text-neutral-600 hover:text-red-400 transition-colors"
                    title="Delete"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </motion.div>
          )}
        </div>
      )}
    </div>
  );
}
