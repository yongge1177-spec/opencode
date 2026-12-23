import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Check,
  Clock,
  ExternalLink,
  ImagePlus,
  Megaphone,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { WaStatusState } from './WhatsAppLinkTab';

type AdminSection = 'broadcast' | 'groups' | 'channels';

interface WaChannelInfo {
  jid: string;
  name: string;
  description: string;
  inviteCode?: string;
  inviteUrl?: string;
  subscribersCount: number;
  role: 'OWNER' | 'ADMIN';
  verified: boolean;
  addedAt: string;
  updatedAt: string;
}

interface WaGroupInfo {
  jid: string;
  name: string;
  participantCount: number;
  isAnnounce: boolean;
  isAdmin?: boolean;
}

interface WaFoundGroup {
  code: string;
  inviteUrl: string;
  jid: string;
  name: string;
  participantCount: number;
  description: string;
  alreadyJoined: boolean;
  requiresApproval: boolean;
}

interface WaJoinResult {
  code: string;
  status: 'joined' | 'pending' | 'already' | 'failed';
  jid?: string;
  error?: string;
}

interface WaBroadcastResult {
  jid: string;
  name: string;
  ok: boolean;
  error?: string;
  sentAt?: string;
}

interface WaBroadcastRecord {
  id: string;
  message: string;
  groups: Array<{ jid: string; name: string }>;
  scheduledAt: string;
  createdAt: string;
  status: 'scheduled' | 'sending' | 'sent' | 'partial' | 'failed' | 'cancelled';
  sentAt?: string;
  results?: WaBroadcastResult[];
  error?: string;
  imageUrl?: string;
  imageName?: string;
}

interface BroadcastImageDraft {
  dataUrl: string;
  mimeType: string;
  name: string;
  sizeBytes: number;
}

const GROUP_COUNT_OPTIONS = [3, 5, 8, 10];

function defaultScheduleInput(): string {
  const dt = new Date(Date.now() + 15 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function statusMeta(status: WaBroadcastRecord['status']): { label: string; className: string } {
  switch (status) {
    case 'scheduled':
      return { label: 'Terjadwal', className: 'text-amber-600 dark:text-amber-400' };
    case 'sending':
      return { label: 'Mengirim...', className: 'text-sky-600 dark:text-sky-400' };
    case 'sent':
      return { label: 'Terkirim', className: 'text-emerald-600 dark:text-emerald-400' };
    case 'partial':
      return { label: 'Sebagian', className: 'text-amber-600 dark:text-amber-400' };
    case 'failed':
      return { label: 'Gagal', className: 'text-red-600 dark:text-red-400' };
    case 'cancelled':
      return { label: 'Dibatalkan', className: 'text-zinc-500 dark:text-zinc-400' };
  }
}

export function WhatsAppAdminTab({
  onOpenWhatsAppLink,
}: {
  onOpenWhatsAppLink?: () => void;
}) {
  const [section, setSection] = useState<AdminSection>('broadcast');
  const [waStatus, setWaStatus] = useState<WaStatusState | null>(null);

  // Joined groups state
  const [groups, setGroups] = useState<WaGroupInfo[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [groupQuery, setGroupQuery] = useState('');
  const [myGroupQuery, setMyGroupQuery] = useState('');
  const [selectedJids, setSelectedJids] = useState<string[]>([]);

  // Broadcast state
  const [message, setMessage] = useState('');
  const [selectedImage, setSelectedImage] = useState<BroadcastImageDraft | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const [timingMode, setTimingMode] = useState<'now' | 'schedule'>('schedule');
  const [scheduleValue, setScheduleValue] = useState<string>(() => defaultScheduleInput());
  const [submitting, setSubmitting] = useState(false);
  const [broadcasts, setBroadcasts] = useState<WaBroadcastRecord[]>([]);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  // Group discovery & auto-join state
  const [discoverTopic, setDiscoverTopic] = useState('');
  const [discoverCount, setDiscoverCount] = useState<number>(5);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoveredGroups, setDiscoveredGroups] = useState<WaFoundGroup[]>([]);
  const [discoveredMeta, setDiscoveredMeta] = useState<{ rawLinksFound: number } | null>(null);
  const [selectedFoundCodes, setSelectedFoundCodes] = useState<string[]>([]);
  const [joiningBatch, setJoiningBatch] = useState(false);
  const [joinResults, setJoinResults] = useState<Record<string, WaJoinResult>>({});

  // Owned WhatsApp Channels state
  const [channels, setChannels] = useState<WaChannelInfo[]>([]);
  const [channelsLoading, setChannelsLoading] = useState(false);
  const [selectedChannelJids, setSelectedChannelJids] = useState<string[]>([]);
  const [channelQuery, setChannelQuery] = useState('');
  const [showManualLink, setShowManualLink] = useState(false);
  const [channelLinkInput, setChannelLinkInput] = useState('');
  const [linkingChannel, setLinkingChannel] = useState(false);
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelDesc, setNewChannelDesc] = useState('');
  const [creatingChannel, setCreatingChannel] = useState(false);
  const [channelPostText, setChannelPostText] = useState('');
  const [channelPostImage, setChannelPostImage] = useState<BroadcastImageDraft | null>(null);
  const channelImageRef = useRef<HTMLInputElement | null>(null);
  const [postingChannel, setPostingChannel] = useState(false);
  const [editingChannelJid, setEditingChannelJid] = useState<string | null>(null);
  const [editChannelName, setEditChannelName] = useState('');
  const [editChannelDesc, setEditChannelDesc] = useState('');
  const [savingChannelEdit, setSavingChannelEdit] = useState(false);

  // Shared feedback banners
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/status');
      if (!res.ok) return;
      const data = (await res.json()) as WaStatusState;
      setWaStatus(data);
    } catch {
      // ignore transient error
    }
  }, []);

  const fetchGroups = useCallback(async () => {
    setGroupsLoading(true);
    setGroupsError(null);
    try {
      const res = await fetch('/api/whatsapp/groups');
      const data = (await res.json()) as { groups?: WaGroupInfo[]; error?: string };
      if (!res.ok) {
        setGroupsError(data.error || 'Gagal memuat daftar grup.');
        return;
      }
      setGroups(Array.isArray(data.groups) ? data.groups : []);
    } catch {
      setGroupsError('Tidak bisa memuat daftar grup saat ini.');
    } finally {
      setGroupsLoading(false);
    }
  }, []);

  const fetchBroadcasts = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/broadcasts');
      if (!res.ok) return;
      const data = (await res.json()) as { broadcasts?: WaBroadcastRecord[] };
      if (Array.isArray(data.broadcasts)) setBroadcasts(data.broadcasts);
    } catch {
      // ignore transient error
    }
  }, []);

  const fetchChannels = useCallback(async () => {
    try {
      const res = await fetch('/api/whatsapp/channels');
      if (!res.ok) return;
      const data = (await res.json()) as { channels?: WaChannelInfo[] };
      if (Array.isArray(data.channels)) {
        setChannels(data.channels);
        setSelectedChannelJids((prev) => {
          const valid = prev.filter((id) => data.channels!.some((c) => c.jid === id));
          return valid.length > 0 ? valid : data.channels!.map((c) => c.jid);
        });
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshChannels = useCallback(async () => {
    setChannelsLoading(true);
    setFeedbackError(null);
    setFeedbackSuccess(null);
    try {
      const res = await fetch('/api/whatsapp/channels/refresh', { method: 'POST' });
      const data = (await res.json()) as { channels?: WaChannelInfo[]; error?: string };
      if (!res.ok) {
        setFeedbackError(data.error || 'Gagal menyegarkan saluran dari WhatsApp.');
        return;
      }
      const list = Array.isArray(data.channels) ? data.channels : [];
      setChannels(list);
      setSelectedChannelJids((prev) => {
        const valid = prev.filter((id) => list.some((c) => c.jid === id));
        return valid.length > 0 ? valid : list.map((c) => c.jid);
      });
      if (list.length > 0) {
        setFeedbackSuccess(`${list.length} saluran milik kamu berhasil dimuat dari WhatsApp.`);
      } else {
        setFeedbackSuccess('Penyegaran selesai. Belum ada saluran milik nomor kamu di WhatsApp.');
      }
    } catch {
      setFeedbackError('Gagal menyegarkan daftar saluran dari WhatsApp.');
    } finally {
      setChannelsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    void fetchBroadcasts();
    void fetchChannels();
  }, [fetchStatus, fetchBroadcasts, fetchChannels]);

  const isConnected = waStatus?.status === 'connected';

  useEffect(() => {
    if (isConnected) {
      void fetchGroups();
    }
  }, [isConnected, fetchGroups]);

  const hasActiveBroadcast = broadcasts.some((b) => b.status === 'scheduled' || b.status === 'sending');
  useEffect(() => {
    const timer = window.setInterval(() => {
      void fetchBroadcasts();
      if (!isConnected) void fetchStatus();
    }, hasActiveBroadcast ? 5000 : 12000);
    return () => window.clearInterval(timer);
  }, [fetchBroadcasts, fetchStatus, hasActiveBroadcast, isConnected]);

  const filteredGroups = useMemo(() => {
    const q = groupQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, groupQuery]);

  const filteredMyGroups = useMemo(() => {
    const q = myGroupQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, myGroupQuery]);

  const toggleGroup = (jid: string) => {
    setSelectedJids((prev) =>
      prev.includes(jid) ? prev.filter((id) => id !== jid) : [...prev, jid],
    );
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = filteredGroups.map((g) => g.jid);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedJids.includes(id));
    if (allSelected) {
      setSelectedJids((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedJids((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const filteredChannels = useMemo(() => {
    const q = channelQuery.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.description && c.description.toLowerCase().includes(q)),
    );
  }, [channels, channelQuery]);

  const allVisibleChannelsSelected =
    filteredChannels.length > 0 &&
    filteredChannels.every((c) => selectedChannelJids.includes(c.jid));

  const toggleSelectAllVisibleChannels = () => {
    const visibleIds = filteredChannels.map((c) => c.jid);
    if (allVisibleChannelsSelected) {
      setSelectedChannelJids((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedChannelJids((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const toggleChannel = (jid: string) => {
    setSelectedChannelJids((prev) =>
      prev.includes(jid) ? prev.filter((id) => id !== jid) : [...prev, jid],
    );
  };

  const handlePickImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFeedbackError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setFeedbackError('Pilih foto dengan format JPG, PNG, WebP, atau GIF.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setFeedbackError('Ukuran foto maksimal 8 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSelectedImage({
          dataUrl: reader.result,
          mimeType: file.type,
          name: file.name,
          sizeBytes: file.size,
        });
      }
    };
    reader.onerror = () => {
      setFeedbackError('Gagal membaca file foto.');
    };
    reader.readAsDataURL(file);
  };

  const handleBroadcastSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackError(null);
    setFeedbackSuccess(null);

    const trimmed = message.trim();
    if (!trimmed && !selectedImage) {
      setFeedbackError('Tulis isi pesan atau pilih foto broadcast terlebih dahulu.');
      return;
    }
    if (selectedJids.length === 0) {
      setFeedbackError('Pilih minimal satu grup WhatsApp.');
      return;
    }

    let scheduledAtIso: string | undefined;
    if (timingMode === 'schedule') {
      const parsed = new Date(scheduleValue);
      if (Number.isNaN(parsed.getTime())) {
        setFeedbackError('Pilih tanggal dan jam pengiriman yang valid.');
        return;
      }
      if (parsed.getTime() < Date.now() + 5000) {
        setFeedbackError('Jadwal pengiriman harus di waktu yang akan datang.');
        return;
      }
      scheduledAtIso = parsed.toISOString();
    }

    const pickedGroups = selectedJids.map((jid) => {
      const found = groups.find((g) => g.jid === jid);
      return { jid, name: found?.name || jid };
    });

    setSubmitting(true);
    try {
      const res = await fetch('/api/whatsapp/broadcasts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          groups: pickedGroups,
          sendNow: timingMode === 'now',
          scheduledAt: scheduledAtIso,
          image: selectedImage
            ? {
                dataBase64: selectedImage.dataUrl,
                mimeType: selectedImage.mimeType,
                name: selectedImage.name,
              }
            : undefined,
        }),
      });
      const data = (await res.json()) as {
        broadcasts?: WaBroadcastRecord[];
        error?: string;
      };
      if (!res.ok) {
        setFeedbackError(data.error || 'Gagal menyimpan broadcast.');
        return;
      }
      if (Array.isArray(data.broadcasts)) setBroadcasts(data.broadcasts);
      setMessage('');
      setSelectedImage(null);
      setSelectedJids([]);
      setScheduleValue(defaultScheduleInput());
      setFeedbackSuccess(
        timingMode === 'now'
          ? `Broadcast selesai diproses untuk ${pickedGroups.length} grup.`
          : `Broadcast dijadwalkan ke ${pickedGroups.length} grup.`,
      );
    } catch {
      setFeedbackError('Koneksi gagal saat mengirim broadcast.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendNow = async (id: string) => {
    setActionBusyId(id);
    setFeedbackError(null);
    try {
      const res = await fetch(`/api/whatsapp/broadcasts/${encodeURIComponent(id)}/send-now`, {
        method: 'POST',
      });
      const data = (await res.json()) as { broadcasts?: WaBroadcastRecord[]; error?: string };
      if (!res.ok) {
        setFeedbackError(data.error || 'Gagal mengirim broadcast sekarang.');
        return;
      }
      if (Array.isArray(data.broadcasts)) setBroadcasts(data.broadcasts);
    } catch {
      setFeedbackError('Gagal mengirim broadcast sekarang.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleCancel = async (id: string) => {
    setActionBusyId(id);
    setFeedbackError(null);
    try {
      const res = await fetch(`/api/whatsapp/broadcasts/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
      });
      const data = (await res.json()) as { broadcasts?: WaBroadcastRecord[]; error?: string };
      if (!res.ok) {
        setFeedbackError(data.error || 'Gagal membatalkan jadwal.');
        return;
      }
      if (Array.isArray(data.broadcasts)) setBroadcasts(data.broadcasts);
    } catch {
      setFeedbackError('Gagal membatalkan jadwal.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setActionBusyId(id);
    setFeedbackError(null);
    try {
      const res = await fetch(`/api/whatsapp/broadcasts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { broadcasts?: WaBroadcastRecord[]; error?: string };
      if (!res.ok) {
        setFeedbackError(data.error || 'Gagal menghapus riwayat.');
        return;
      }
      if (Array.isArray(data.broadcasts)) setBroadcasts(data.broadcasts);
    } catch {
      setFeedbackError('Gagal menghapus riwayat.');
    } finally {
      setActionBusyId(null);
    }
  };

  // Discover real WhatsApp groups via web search + live verification
  const handleDiscoverGroups = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setDiscoverLoading(true);
    setJoinResults({});
    try {
      const res = await fetch('/api/whatsapp/groups/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: discoverTopic.trim(), count: discoverCount }),
      });
      const data = (await res.json()) as {
        groups?: WaFoundGroup[];
        rawLinksFound?: number;
        error?: string;
      };
      if (!res.ok) {
        setFeedbackError(data.error || 'Gagal mencari grup WhatsApp.');
        return;
      }
      const list = Array.isArray(data.groups) ? data.groups : [];
      setDiscoveredGroups(list);
      setDiscoveredMeta({ rawLinksFound: data.rawLinksFound || 0 });
      const joinable = list.filter((g) => !g.alreadyJoined).map((g) => g.code);
      setSelectedFoundCodes(joinable);
      if (list.length === 0) {
        setFeedbackError('Belum ketemu link grup aktif untuk pencarian itu. Coba topik lain atau tempel link chat.whatsapp.com.');
      } else {
        setFeedbackSuccess(`${list.length} grup aktif ditemukan & sudah diverifikasi langsung di WhatsApp.`);
      }
    } catch {
      setFeedbackError('Koneksi gagal saat mencari grup.');
    } finally {
      setDiscoverLoading(false);
    }
  };

  const toggleFoundCode = (code: string) => {
    setSelectedFoundCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  };

  const handleJoinGroups = async (codes: string[]) => {
    const clean = codes.filter(Boolean);
    if (clean.length === 0) return;
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setJoiningBatch(true);
    try {
      const res = await fetch('/api/whatsapp/groups/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codes: clean }),
      });
      const data = (await res.json()) as {
        results?: WaJoinResult[];
        joinedCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setFeedbackError(data.error || 'Gagal bergabung ke grup.');
        return;
      }
      const nextMap: Record<string, WaJoinResult> = {};
      for (const r of data.results || []) {
        nextMap[r.code] = r;
      }
      setJoinResults((prev) => ({ ...prev, ...nextMap }));
      setSelectedFoundCodes((prev) =>
        prev.filter((c) => nextMap[c]?.status !== 'joined' && nextMap[c]?.status !== 'already'),
      );
      const joined = data.joinedCount || 0;
      const pending = (data.results || []).filter((r) => r.status === 'pending').length;
      setFeedbackSuccess(
        `Selesai: ${joined} grup berhasil masuk${pending > 0 ? `, ${pending} menunggu persetujuan admin` : ''}.`,
      );
      void fetchGroups();
    } catch {
      setFeedbackError('Gagal menghubungi server saat bergabung ke grup.');
    } finally {
      setJoiningBatch(false);
    }
  };

  const handlePickChannelImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFeedbackError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setFeedbackError('Pilih foto dengan format JPG, PNG, WebP, atau GIF.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setFeedbackError('Ukuran foto maksimal 8 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setChannelPostImage({
          dataUrl: reader.result,
          mimeType: file.type,
          name: file.name,
          sizeBytes: file.size,
        });
      }
    };
    reader.onerror = () => setFeedbackError('Gagal membaca file foto.');
    reader.readAsDataURL(file);
  };

  const handleLinkChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackError(null);
    setFeedbackSuccess(null);
    const input = channelLinkInput.trim();
    if (!input) {
      setFeedbackError('Tempel link saluran WhatsApp, kode undangan, atau ID @newsletter.');
      return;
    }
    setLinkingChannel(true);
    try {
      const res = await fetch('/api/whatsapp/channels/link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input }),
      });
      const data = (await res.json()) as {
        channel?: WaChannelInfo;
        channels?: WaChannelInfo[];
        error?: string;
      };
      if (!res.ok) {
        setFeedbackError(data.error || 'Gagal menghubungkan saluran.');
        return;
      }
      if (Array.isArray(data.channels)) setChannels(data.channels);
      if (data.channel?.jid) {
        setSelectedChannelJids((prev) => Array.from(new Set([...prev, data.channel!.jid])));
      }
      setChannelLinkInput('');
      setFeedbackSuccess(`Saluran "${data.channel?.name || ''}" berhasil terhubung.`);
    } catch {
      setFeedbackError('Koneksi gagal saat menghubungkan saluran.');
    } finally {
      setLinkingChannel(false);
    }
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackError(null);
    setFeedbackSuccess(null);
    if (!newChannelName.trim()) {
      setFeedbackError('Nama saluran wajib diisi.');
      return;
    }
    setCreatingChannel(true);
    try {
      const res = await fetch('/api/whatsapp/channels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newChannelName.trim(),
          description: newChannelDesc.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        channel?: WaChannelInfo;
        channels?: WaChannelInfo[];
        error?: string;
      };
      if (!res.ok) {
        setFeedbackError(data.error || 'Gagal membuat saluran.');
        return;
      }
      if (Array.isArray(data.channels)) setChannels(data.channels);
      if (data.channel?.jid) {
        setSelectedChannelJids((prev) => Array.from(new Set([data.channel!.jid, ...prev])));
      }
      setNewChannelName('');
      setNewChannelDesc('');
      setShowCreateChannel(false);
      setFeedbackSuccess(`Saluran baru "${data.channel?.name || ''}" berhasil dibuat.`);
    } catch {
      setFeedbackError('Gagal menghubungi server saat membuat saluran.');
    } finally {
      setCreatingChannel(false);
    }
  };

  const handleSaveChannelEdit = async (jid: string) => {
    setFeedbackError(null);
    setFeedbackSuccess(null);
    setSavingChannelEdit(true);
    try {
      const res = await fetch(`/api/whatsapp/channels/${encodeURIComponent(jid)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editChannelName.trim(),
          description: editChannelDesc.trim(),
        }),
      });
      const data = (await res.json()) as { channels?: WaChannelInfo[]; error?: string };
      if (!res.ok) {
        setFeedbackError(data.error || 'Gagal memperbarui info saluran.');
        return;
      }
      if (Array.isArray(data.channels)) setChannels(data.channels);
      setEditingChannelJid(null);
      setFeedbackSuccess('Info saluran diperbarui.');
    } catch {
      setFeedbackError('Gagal menghubungi server saat menyimpan perubahan.');
    } finally {
      setSavingChannelEdit(false);
    }
  };

  const handleUnlinkChannel = async (ch: WaChannelInfo) => {
    setFeedbackError(null);
    setFeedbackSuccess(null);
    try {
      const res = await fetch(`/api/whatsapp/channels/${encodeURIComponent(ch.jid)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { channels?: WaChannelInfo[]; error?: string };
      if (!res.ok) {
        setFeedbackError(data.error || 'Gagal melepas saluran.');
        return;
      }
      if (Array.isArray(data.channels)) setChannels(data.channels);
      setSelectedChannelJids((prev) => prev.filter((id) => id !== ch.jid));
      setFeedbackSuccess(`Saluran "${ch.name}" dilepas dari dashboard.`);
    } catch {
      setFeedbackError('Gagal menghubungi server.');
    }
  };

  const handlePostToChannels = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackError(null);
    setFeedbackSuccess(null);
    if (selectedChannelJids.length === 0) {
      setFeedbackError('Pilih minimal 1 saluran milik kamu.');
      return;
    }
    if (!channelPostText.trim() && !channelPostImage) {
      setFeedbackError('Tulis pesan atau pilih foto untuk diposting.');
      return;
    }
    setPostingChannel(true);
    try {
      const res = await fetch('/api/whatsapp/channels/post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jids: selectedChannelJids,
          message: channelPostText.trim(),
          ...(channelPostImage
            ? {
                image: {
                  dataBase64: channelPostImage.dataUrl,
                  mimeType: channelPostImage.mimeType,
                  name: channelPostImage.name,
                },
              }
            : {}),
        }),
      });
      const data = (await res.json()) as {
        results?: Array<{ jid: string; name: string; ok: boolean; error?: string }>;
        error?: string;
      };
      if (!res.ok) {
        setFeedbackError(data.error || 'Gagal mengirim postingan ke saluran.');
        return;
      }
      const list = data.results || [];
      const okCount = list.filter((r) => r.ok).length;
      const failCount = list.length - okCount;
      if (okCount > 0) {
        setChannelPostText('');
        setChannelPostImage(null);
        setFeedbackSuccess(
          `Postingan terkirim ke ${okCount} saluran${failCount > 0 ? ` (${failCount} gagal)` : ''}.`,
        );
      } else {
        setFeedbackError(list[0]?.error || 'Gagal mengirim postingan ke saluran.');
      }
    } catch {
      setFeedbackError('Gagal menghubungi server saat memposting ke saluran.');
    } finally {
      setPostingChannel(false);
    }
  };

  const allVisibleSelected =
    filteredGroups.length > 0 && filteredGroups.every((g) => selectedJids.includes(g.jid));

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4 text-zinc-900 dark:text-zinc-100">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight">
            WhatsApp Admin
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {isConnected
              ? `Terhubung${waStatus?.connectedName ? ` · ${waStatus.connectedName}` : ''}`
              : 'Belum terhubung'}
          </p>
        </div>

        {onOpenWhatsAppLink && (
          <button
            type="button"
            onClick={onOpenWhatsAppLink}
            className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 text-xs font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
          >
            Tautan WA
          </button>
        )}
      </div>

      {/* Top Feature Switcher */}
      <div className="grid grid-cols-3 rounded-2xl bg-zinc-200/70 dark:bg-zinc-900 p-1 gap-1 border border-transparent dark:border-zinc-800/80">
        <button
          type="button"
          onClick={() => {
            setSection('broadcast');
            setFeedbackError(null);
            setFeedbackSuccess(null);
          }}
          className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl px-1.5 text-xs font-semibold transition-colors ${
            section === 'broadcast'
              ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
          }`}
        >
          <Megaphone className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Broadcast</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setSection('groups');
            setFeedbackError(null);
            setFeedbackSuccess(null);
          }}
          className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl px-1.5 text-xs font-semibold transition-colors ${
            section === 'groups'
              ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
          }`}
        >
          <Users className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Grup</span>
          {groups.length > 0 && (
            <span className="hidden sm:inline font-mono text-[11px] opacity-65 tabular-nums">{groups.length}</span>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            setSection('channels');
            setFeedbackError(null);
            setFeedbackSuccess(null);
            if (channels.length === 0) {
              void refreshChannels();
            } else {
              void fetchChannels();
            }
          }}
          className={`inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl px-1.5 text-xs font-semibold transition-colors ${
            section === 'channels'
              ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
              : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
          }`}
        >
          <Radio className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Saluran</span>
          {channels.length > 0 && (
            <span className="hidden sm:inline font-mono text-[11px] opacity-65 tabular-nums">{channels.length}</span>
          )}
        </button>
      </div>

      {/* Feedback Banners */}
      {feedbackError && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
          <span>{feedbackError}</span>
          <button type="button" onClick={() => setFeedbackError(null)} aria-label="Tutup pesan">
            <X className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      )}
      {feedbackSuccess && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          <span>{feedbackSuccess}</span>
          <button type="button" onClick={() => setFeedbackSuccess(null)} aria-label="Tutup pesan">
            <X className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      )}

      {/* Not Connected Gate */}
      {!isConnected && (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-5 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-zinc-200/70 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">
            {section === 'broadcast' ? (
              <Megaphone className="h-5 w-5" />
            ) : section === 'channels' ? (
              <Radio className="h-5 w-5" />
            ) : (
              <Users className="h-5 w-5" />
            )}
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold">Tautkan WhatsApp dulu</p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-xs mx-auto">
              Setelah nomor WhatsApp tertaut, fitur{' '}
              {section === 'broadcast'
                ? 'broadcast terjadwal'
                : section === 'channels'
                  ? 'saluran milik kamu'
                  : 'cari & gabung grup asli'}{' '}
              otomatis siap dipakai.
            </p>
          </div>
          {onOpenWhatsAppLink && (
            <button
              type="button"
              onClick={onOpenWhatsAppLink}
              className="inline-flex h-10 items-center justify-center rounded-xl bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900"
            >
              Buka Tautan WhatsApp
            </button>
          )}
        </div>
      )}

      {/* ───────── SECTION 1: BROADCAST ───────── */}
      {section === 'broadcast' && (
        <div className="space-y-5">
          {isConnected && (
            <form
              onSubmit={handleBroadcastSubmit}
              className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4 space-y-4"
            >
              {/* Group Picker */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    <Users className="h-3.5 w-3.5 text-zinc-500" />
                    <span>Pilih Grup Tujuan</span>
                    <span className="font-mono text-[11px] font-normal text-zinc-500 tabular-nums">
                      {selectedJids.length}/{groups.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {filteredGroups.length > 0 && (
                      <button
                        type="button"
                        onClick={toggleSelectAllVisible}
                        className="text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white"
                      >
                        {allVisibleSelected ? 'Batal semua' : 'Pilih semua'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={groupsLoading}
                      onClick={() => void fetchGroups()}
                      aria-label="Muat ulang daftar grup"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${groupsLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                  <input
                    type="text"
                    value={groupQuery}
                    onChange={(e) => setGroupQuery(e.target.value)}
                    placeholder="Cari nama grup..."
                    className="h-10 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 pl-9 pr-3 text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
                  />
                </div>

                {groupsError && (
                  <p className="text-xs text-red-600 dark:text-red-400">{groupsError}</p>
                )}

                <div className="max-h-52 overflow-y-auto divide-y divide-zinc-200/70 dark:divide-zinc-800 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                  {groupsLoading && groups.length === 0 ? (
                    <p className="p-4 text-center text-xs text-zinc-500">Memuat daftar grup...</p>
                  ) : filteredGroups.length === 0 ? (
                    <p className="p-4 text-center text-xs text-zinc-500">
                      {groups.length === 0
                        ? 'Belum ada grup di nomor ini. Buka tab Grup untuk menambah.'
                        : 'Nama grup tidak cocok dengan pencarian.'}
                    </p>
                  ) : (
                    filteredGroups.map((group) => {
                      const checked = selectedJids.includes(group.jid);
                      return (
                        <button
                          key={group.jid}
                          type="button"
                          onClick={() => toggleGroup(group.jid)}
                          className={`flex min-h-[46px] w-full items-center gap-3 px-3.5 py-2 text-left transition-colors ${
                            checked
                              ? 'bg-zinc-100 dark:bg-zinc-900'
                              : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                          }`}
                        >
                          <span
                            className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                              checked
                                ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
                                : 'border-zinc-300 dark:border-zinc-700'
                            }`}
                          >
                            {checked && <Check className="h-3 w-3 stroke-[2.6]" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold">{group.name}</p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                              {group.participantCount} anggota
                              {group.isAnnounce ? ' · Khusus admin' : ''}
                            </p>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Message & Optional Photo */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="wa-broadcast-msg" className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    {selectedImage ? 'Caption Foto (opsional)' : 'Pesan Broadcast'}
                  </label>
                  <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                    {message.length}/3500
                  </span>
                </div>
                <textarea
                  id="wa-broadcast-msg"
                  value={message}
                  onChange={(e) => setMessage(e.target.value.slice(0, 3500))}
                  rows={4}
                  placeholder={
                    selectedImage
                      ? 'Tulis caption untuk foto (boleh dikosongkan)...'
                      : 'Tulis pesan yang ingin dikirim ke grup terpilih...'
                  }
                  className="w-full resize-y rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 p-3 text-sm leading-snug placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
                />

                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handlePickImage}
                  className="hidden"
                />

                {selectedImage ? (
                  <div className="flex items-center gap-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 p-2">
                    <img
                      src={selectedImage.dataUrl}
                      alt={selectedImage.name}
                      className="h-14 w-14 shrink-0 rounded-lg object-cover border border-zinc-200/80 dark:border-zinc-800"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold">{selectedImage.name}</p>
                      <p className="text-[11px] text-zinc-500 tabular-nums">
                        {Math.max(1, Math.round(selectedImage.sizeBytes / 1024))} KB
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedImage(null)}
                      aria-label="Hapus foto"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900 transition-colors"
                  >
                    <ImagePlus className="h-4 w-4 text-zinc-500" />
                    <span>Lampirkan Foto</span>
                  </button>
                )}
              </div>

              {/* Timing Selector */}
              <div className="space-y-2.5">
                <div className="inline-flex rounded-xl bg-zinc-200/70 dark:bg-zinc-800/80 p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => setTimingMode('schedule')}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                      timingMode === 'schedule'
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                    }`}
                  >
                    <CalendarClock className="h-3.5 w-3.5" />
                    <span>Jadwalkan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimingMode('now')}
                    className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                      timingMode === 'now'
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                    }`}
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Kirim Sekarang</span>
                  </button>
                </div>

                {timingMode === 'schedule' && (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <input
                      type="datetime-local"
                      value={scheduleValue}
                      onChange={(e) => setScheduleValue(e.target.value)}
                      className="h-11 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3.5 text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
                    />
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Otomatis terkirim dari server sesuai jam lokal ini.
                    </span>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || selectedJids.length === 0 || (!message.trim() && !selectedImage)}
                className="inline-flex h-11 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-zinc-900 dark:bg-white px-5 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50"
              >
                {submitting ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : timingMode === 'schedule' ? (
                  <Clock className="h-3.5 w-3.5" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>
                  {submitting
                    ? 'Memproses...'
                    : timingMode === 'schedule'
                      ? `Jadwalkan ke ${selectedJids.length} grup`
                      : `Kirim ke ${selectedJids.length} grup`}
                </span>
              </button>
            </form>
          )}

          {/* Broadcast Queue & History */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                Jadwal & Riwayat Broadcast
              </h3>
              {broadcasts.length > 0 && (
                <span className="font-mono text-[11px] text-zinc-400 tabular-nums">
                  {broadcasts.length}
                </span>
              )}
            </div>

            {broadcasts.length === 0 ? (
              <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 text-center text-xs text-zinc-500 dark:text-zinc-400">
                Belum ada jadwal atau riwayat broadcast.
              </div>
            ) : (
              <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                {broadcasts.map((item) => {
                  const meta = statusMeta(item.status);
                  const busy = actionBusyId === item.id;
                  return (
                    <div key={item.id} className="p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className={`font-semibold ${meta.className}`}>{meta.label}</span>
                        <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                          {item.status === 'sent' || item.status === 'partial'
                            ? formatDateTime(item.sentAt || item.scheduledAt)
                            : formatDateTime(item.scheduledAt)}
                        </span>
                      </div>

                      <div className="flex items-start gap-3">
                        {item.imageUrl && (
                          <img
                            src={item.imageUrl}
                            alt={item.imageName || 'Foto broadcast'}
                            className="h-14 w-14 shrink-0 rounded-xl object-cover border border-zinc-200/80 dark:border-zinc-800"
                          />
                        )}
                        <p className="text-xs text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap break-words line-clamp-3 flex-1 min-w-0">
                          {item.message || (item.imageUrl ? '(Foto tanpa caption)' : '')}
                        </p>
                      </div>

                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {item.groups.length} grup: {item.groups.map((g) => g.name).join(', ')}
                      </p>

                      {item.error && (
                        <p className="text-[11px] text-red-600 dark:text-red-400">{item.error}</p>
                      )}

                      <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
                        {item.status === 'scheduled' && (
                          <>
                            <button
                              type="button"
                              disabled={busy || !isConnected}
                              onClick={() => void handleSendNow(item.id)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-zinc-900 dark:bg-white px-3 text-[11px] font-semibold text-white dark:text-zinc-900 disabled:opacity-50"
                            >
                              <Send className="h-3 w-3" />
                              <span>Kirim sekarang</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleCancel(item.id)}
                              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 px-3 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-900 disabled:opacity-50"
                            >
                              <span>Batalkan</span>
                            </button>
                          </>
                        )}
                        {item.status !== 'sending' && item.status !== 'scheduled' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDelete(item.id)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 text-[11px] font-medium text-zinc-500 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-50"
                          >
                            <Trash2 className="h-3 w-3" />
                            <span>Hapus</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ───────── SECTION 2: GRUP (Cari & Perbanyak Grup Asli + Daftar Grup Saya) ───────── */}
      {section === 'groups' && isConnected && (
        <div className="space-y-5">
          {/* Discover & Join Real Public Groups */}
          <form
            onSubmit={handleDiscoverGroups}
            className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4 space-y-4"
          >
            <div className="space-y-1">
              <h3 className="text-sm font-semibold">Tambah Grup Otomatis</h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Mencari link grup publik asli di web lalu mengecek langsung ke WhatsApp supaya yang tampil hanya grup aktif.
              </p>
            </div>

            <div className="space-y-2">
              <label htmlFor="wa-discover-topic" className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Topik / Kata Kunci (opsional)
              </label>
              <input
                id="wa-discover-topic"
                type="text"
                value={discoverTopic}
                onChange={(e) => setDiscoverTopic(e.target.value)}
                placeholder="Kosongkan untuk acak, atau isi topik / tempel link chat.whatsapp.com"
                className="h-11 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3.5 text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Jumlah Grup
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Jeda aman 4,5 dtk per grup (maks. 10/batch)
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {GROUP_COUNT_OPTIONS.map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setDiscoverCount(num)}
                    className={`h-10 rounded-xl border text-xs font-semibold tabular-nums transition-colors ${
                      discoverCount === num
                        ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
                        : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                    }`}
                  >
                    +{num}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={discoverLoading || joiningBatch}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 dark:bg-white px-5 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50"
            >
              {discoverLoading ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              <span>
                {discoverLoading
                  ? 'Mencari & verifikasi grup asli...'
                  : `Cari ${discoverCount} Grup Asli`}
              </span>
            </button>

            <p className="text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
              Catatan: terlalu sering masuk banyak grup acak bisa memicu pembatasan sementara dari WhatsApp, jadi periksa hasilnya dulu lalu klik gabung.
            </p>
          </form>

          {/* Discovered Verified Groups Results */}
          {discoveredGroups.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                  Hasil Terverifikasi ({discoveredGroups.length}
                  {discoveredMeta ? ` dari ${discoveredMeta.rawLinksFound} link` : ''})
                </span>
                {selectedFoundCodes.length > 0 && (
                  <button
                    type="button"
                    disabled={joiningBatch}
                    onClick={() => void handleJoinGroups(selectedFoundCodes)}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50"
                  >
                    {joiningBatch ? (
                      <RefreshCw className="h-3 w-3 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {joiningBatch
                        ? 'Sedang bergabung...'
                        : `Gabung ${selectedFoundCodes.length} Grup`}
                    </span>
                  </button>
                )}
              </div>

              <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                {discoveredGroups.map((g) => {
                  const res = joinResults[g.code];
                  const isJoined = g.alreadyJoined || res?.status === 'joined' || res?.status === 'already';
                  const checked = selectedFoundCodes.includes(g.code);
                  return (
                    <div key={g.code} className="p-3.5 space-y-1.5">
                      <div className="flex items-start justify-between gap-3">
                        <button
                          type="button"
                          disabled={isJoined || joiningBatch}
                          onClick={() => toggleFoundCode(g.code)}
                          className="flex items-start gap-2.5 min-w-0 flex-1 text-left disabled:cursor-default"
                        >
                          <span
                            className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                              isJoined
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600'
                                : checked
                                  ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
                                  : 'border-zinc-300 dark:border-zinc-700'
                            }`}
                          >
                            {(checked || isJoined) && <Check className="h-3 w-3 stroke-[2.6]" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold truncate">{g.name}</p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                              {g.participantCount} anggota
                              {g.requiresApproval ? ' · Perlu izin admin' : ''}
                            </p>
                          </div>
                        </button>

                        <a
                          href={g.inviteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Buka tautan grup"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 hover:text-zinc-700 dark:hover:text-zinc-200"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>

                      {g.description && (
                        <p className="pl-7 text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-2">
                          {g.description}
                        </p>
                      )}

                      <div className="pl-7 flex items-center justify-between gap-2 pt-0.5">
                        {res?.status === 'joined' ? (
                          <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                            Berhasil masuk
                          </span>
                        ) : res?.status === 'pending' ? (
                          <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                            Permintaan terkirim (menunggu admin)
                          </span>
                        ) : isJoined ? (
                          <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                            Sudah bergabung
                          </span>
                        ) : res?.status === 'failed' ? (
                          <span className="text-[11px] text-red-600 dark:text-red-400">
                            {res.error || 'Gagal bergabung'}
                          </span>
                        ) : (
                          <span className="text-[11px] text-zinc-400">Siap bergabung</span>
                        )}

                        {!isJoined && res?.status !== 'pending' && (
                          <button
                            type="button"
                            disabled={joiningBatch}
                            onClick={() => void handleJoinGroups([g.code])}
                            className="inline-flex min-h-[28px] items-center rounded-lg border border-zinc-200 dark:border-zinc-700 px-2.5 text-[11px] font-medium hover:bg-zinc-50 dark:hover:bg-zinc-900 disabled:opacity-50"
                          >
                            Gabung
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* My Joined Groups Directory */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                Grup di Nomor Saya ({groups.length})
              </h3>
              <button
                type="button"
                disabled={groupsLoading}
                onClick={() => void fetchGroups()}
                className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${groupsLoading ? 'animate-spin' : ''}`} />
                <span>Segarkan</span>
              </button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={myGroupQuery}
                onChange={(e) => setMyGroupQuery(e.target.value)}
                placeholder="Cari grup yang sudah diikuti..."
                className="h-10 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 pl-9 pr-3 text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
              />
            </div>

            <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950">
              {groupsLoading && groups.length === 0 ? (
                <p className="p-4 text-center text-xs text-zinc-500">Memuat daftar grup...</p>
              ) : filteredMyGroups.length === 0 ? (
                <p className="p-4 text-center text-xs text-zinc-500">
                  {groups.length === 0
                    ? 'Belum ada grup di nomor ini.'
                    : 'Nama grup tidak ditemukan.'}
                </p>
              ) : (
                filteredMyGroups.map((g) => (
                  <div key={g.jid} className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold">{g.name}</p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {g.participantCount} anggota
                        {g.isAnnounce ? ' · Khusus admin' : ''}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ──────────────── SALURAN SAYA SECTION ──────────────── */}
      {/* ──────────────── SALURAN SAYA SECTION ──────────────── */}
      {section === 'channels' && (
        <div className="space-y-4">
          {/* Header Bar: Status & Refresh */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Saluran di WhatsApp Saya
                </h3>
                <span className="inline-flex items-center rounded-full bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                  Otomatis
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Daftar saluran yang kamu miliki atau kelola (Pemilik/Admin) otomatis diambil langsung dari WhatsApp kamu tanpa perlu masukkan link.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={channelsLoading || !isConnected}
                onClick={() => void refreshChannels()}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${channelsLoading ? 'animate-spin' : ''}`} />
                <span>{channelsLoading ? 'Menyegarkan...' : 'Segarkan dari WA'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCreateChannel((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-3 text-xs font-semibold text-white dark:text-zinc-900 hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showCreateChannel ? 'Tutup Form' : 'Buat Saluran'}</span>
              </button>
            </div>
          </div>

          {/* Form Buat Saluran Baru (Collapsible) */}
          {showCreateChannel && (
            <form
              onSubmit={(e) => void handleCreateChannel(e)}
              className="space-y-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold">Buat Saluran Baru di WhatsApp</h4>
                <button
                  type="button"
                  onClick={() => setShowCreateChannel(false)}
                  className="text-xs text-zinc-400 hover:text-zinc-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <input
                type="text"
                value={newChannelName}
                onChange={(e) => setNewChannelName(e.target.value)}
                placeholder="Nama saluran baru..."
                disabled={creatingChannel || !isConnected}
                className="h-10 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3 text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400/40 disabled:opacity-50"
              />
              <textarea
                rows={2}
                value={newChannelDesc}
                onChange={(e) => setNewChannelDesc(e.target.value)}
                placeholder="Deskripsi saluran (opsional)..."
                disabled={creatingChannel || !isConnected}
                className="w-full resize-none rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400/40 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={creatingChannel || !isConnected || !newChannelName.trim()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0B0F17] dark:bg-zinc-100 px-4 text-xs font-semibold text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50"
              >
                {creatingChannel ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                <span>Buat & Tambahkan ke Dashboard</span>
              </button>
            </form>
          )}

          {/* Saluran Selector (Same look & feel as Grup Selector in Broadcast) */}
          <div className="space-y-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                <Radio className="h-3.5 w-3.5 text-zinc-500" />
                <span>Pilih Saluran Milik Saya</span>
                <span className="font-mono text-[11px] font-normal text-zinc-500 tabular-nums">
                  {selectedChannelJids.length}/{channels.length}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {filteredChannels.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleSelectAllVisibleChannels}
                    className="text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white"
                  >
                    {allVisibleChannelsSelected ? 'Batal semua' : 'Pilih semua'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={channelsLoading}
                  onClick={() => void refreshChannels()}
                  aria-label="Segarkan saluran dari WhatsApp"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${channelsLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Search filter */}
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={channelQuery}
                onChange={(e) => setChannelQuery(e.target.value)}
                placeholder="Cari saluran milik saya..."
                className="h-10 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 pl-9 pr-3 text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
              />
            </div>

            {/* Channel List */}
            <div className="max-h-72 overflow-y-auto divide-y divide-zinc-200/70 dark:divide-zinc-800 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950">
              {channelsLoading && channels.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <RefreshCw className="mx-auto h-5 w-5 animate-spin text-zinc-400" />
                  <p className="text-xs text-zinc-500">Mendeteksi saluran milik nomor kamu langsung dari WhatsApp...</p>
                </div>
              ) : channels.length === 0 ? (
                <div className="p-6 text-center space-y-3">
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-500">
                    <Radio className="h-5 w-5" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      Belum ada saluran milik nomor kamu yang terdeteksi
                    </p>
                    <p className="text-[11px] text-zinc-500 max-w-sm mx-auto">
                      Pastikan kamu memiliki saluran di WhatsApp dengan nomor ini (sebagai Pemilik atau Admin).
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={channelsLoading}
                      onClick={() => void refreshChannels()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 px-3 text-xs font-medium text-white dark:text-zinc-900"
                    >
                      <RefreshCw className={`h-3 w-3 ${channelsLoading ? 'animate-spin' : ''}`} />
                      <span>Segarkan dari WhatsApp</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCreateChannel(true)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-xs font-medium text-zinc-700 dark:text-zinc-200"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Buat Saluran Baru</span>
                    </button>
                  </div>
                </div>
              ) : filteredChannels.length === 0 ? (
                <p className="p-4 text-center text-xs text-zinc-500">
                  Tidak ada saluran yang cocok dengan "{channelQuery}".
                </p>
              ) : (
                filteredChannels.map((ch) => {
                  const checked = selectedChannelJids.includes(ch.jid);
                  const isEditing = editingChannelJid === ch.jid;
                  return (
                    <div
                      key={ch.jid}
                      className={`transition-colors ${
                        checked ? 'bg-zinc-50/80 dark:bg-zinc-900/60' : 'hover:bg-zinc-50/40 dark:hover:bg-zinc-900/30'
                      }`}
                    >
                      <div className="flex items-start gap-3 p-3">
                        <button
                          type="button"
                          onClick={() => toggleChannel(ch.jid)}
                          aria-label={`Pilih saluran ${ch.name}`}
                          className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                            checked
                              ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
                              : 'border-zinc-300 dark:border-zinc-700'
                          }`}
                        >
                          {checked && <Check className="h-3 w-3 stroke-[2.6]" />}
                        </button>

                        <div
                          className="min-w-0 flex-1 cursor-pointer select-none space-y-0.5"
                          onClick={() => toggleChannel(ch.jid)}
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">{ch.name}</p>
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                ch.role === 'OWNER'
                                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                              }`}
                            >
                              {ch.role === 'OWNER' ? 'Pemilik' : 'Admin'}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                            {ch.subscribersCount.toLocaleString('id-ID')} pengikut
                          </p>
                          {ch.description && (
                            <p className="text-[11px] text-zinc-600 dark:text-zinc-400 line-clamp-1">
                              {ch.description}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {ch.inviteUrl && (
                            <a
                              href={ch.inviteUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label="Buka tautan saluran di WhatsApp"
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditing) {
                                setEditingChannelJid(null);
                              } else {
                                setEditingChannelJid(ch.jid);
                                setEditChannelName(ch.name);
                                setEditChannelDesc(ch.description);
                              }
                            }}
                            aria-label="Edit nama saluran"
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUnlinkChannel(ch)}
                            aria-label="Hapus dari daftar saluran terpilih"
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Inline Edit Form */}
                      {isEditing && (
                        <div className="space-y-2 border-t border-zinc-200/70 dark:border-zinc-800 p-3 pl-10 bg-zinc-50 dark:bg-zinc-900/40">
                          <input
                            type="text"
                            value={editChannelName}
                            onChange={(e) => setEditChannelName(e.target.value)}
                            placeholder="Nama saluran"
                            className="h-8.5 w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
                          />
                          <textarea
                            rows={2}
                            value={editChannelDesc}
                            onChange={(e) => setEditChannelDesc(e.target.value)}
                            placeholder="Deskripsi saluran"
                            className="w-full resize-none rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={savingChannelEdit || !editChannelName.trim()}
                              onClick={() => void handleSaveChannelEdit(ch.jid)}
                              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[#0B0F17] dark:bg-zinc-100 px-3 text-xs font-semibold text-white dark:text-zinc-950 disabled:opacity-50"
                            >
                              {savingChannelEdit && <RefreshCw className="h-3 w-3 animate-spin" />}
                              <span>Simpan</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingChannelJid(null)}
                              className="h-7 rounded-lg border border-zinc-200 dark:border-zinc-800 px-2.5 text-xs font-medium text-zinc-600 dark:text-zinc-400"
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Form Posting / Broadcast ke Saluran Terpilih */}
          <form
            onSubmit={(e) => void handlePostToChannels(e)}
            className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Kirim Postingan ke Saluran Terpilih
              </h3>
              <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                {selectedChannelJids.length} saluran terpilih
              </span>
            </div>

            <textarea
              rows={3}
              value={channelPostText}
              onChange={(e) => setChannelPostText(e.target.value)}
              placeholder="Tulis postingan untuk pengikut saluran kamu..."
              disabled={postingChannel || !isConnected}
              className="w-full resize-none rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-3 py-2.5 text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400/40 disabled:opacity-50"
            />

            <input
              ref={channelImageRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={handlePickChannelImage}
              className="hidden"
            />

            {channelPostImage && (
              <div className="flex items-center gap-3 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 p-2">
                <img
                  src={channelPostImage.dataUrl}
                  alt={channelPostImage.name}
                  className="h-12 w-12 rounded-lg object-cover shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-medium">{channelPostImage.name}</p>
                  <p className="text-[11px] text-zinc-500 tabular-nums">
                    {Math.max(1, Math.round(channelPostImage.sizeBytes / 1024))} KB
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setChannelPostImage(null)}
                  aria-label="Hapus foto"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:text-red-500"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={postingChannel || !isConnected}
                onClick={() => channelImageRef.current?.click()}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 text-xs font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span>{channelPostImage ? 'Ganti Foto' : 'Tambah Foto'}</span>
              </button>
              <button
                type="submit"
                disabled={
                  postingChannel ||
                  !isConnected ||
                  selectedChannelJids.length === 0 ||
                  (!channelPostText.trim() && !channelPostImage)
                }
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#0B0F17] dark:bg-zinc-100 px-4 text-xs font-semibold text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50"
              >
                {postingChannel ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>
                  {selectedChannelJids.length > 0
                    ? `Kirim ke ${selectedChannelJids.length} Saluran`
                    : 'Pilih Saluran Terlebih Dahulu'}
                </span>
              </button>
            </div>
          </form>

          {/* Collapsible Secondary Tool: Tautkan Manual jika diperlukan */}
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={() => setShowManualLink((v) => !v)}
              className="text-[11px] text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 underline underline-offset-2"
            >
              {showManualLink ? 'Tutup Tautan Manual' : 'Punya link saluran yang belum terdeteksi? Tautkan manual (opsional)'}
            </button>
            {showManualLink && (
              <form
                onSubmit={(e) => void handleLinkChannel(e)}
                className="mt-3 flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 bg-zinc-50 dark:bg-zinc-900/50"
              >
                <input
                  type="text"
                  value={channelLinkInput}
                  onChange={(e) => setChannelLinkInput(e.target.value)}
                  placeholder="Tempel link whatsapp.com/channel/... atau ID @newsletter"
                  disabled={linkingChannel || !isConnected}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-xs placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400/40 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={linkingChannel || !isConnected || !channelLinkInput.trim()}
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 px-3 text-xs font-semibold text-white dark:text-zinc-950 hover:opacity-90 disabled:opacity-50"
                >
                  {linkingChannel && <RefreshCw className="h-3.5 w-3.5 animate-spin" />}
                  <span>Tautkan</span>
                </button>
              </form>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
