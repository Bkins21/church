import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import * as XLSX from 'xlsx';
import { 
  Lock, User, Mail, Database, Trash2, LogOut, CheckCircle2, 
  AlertCircle, Upload, Loader2, Plus, Search, FileText, Music, 
  Settings, Key, Eye, EyeOff, LayoutDashboard, Users, MessageSquare, Clipboard, ArrowLeft,
  Image as ImageIcon, Calendar, BarChart3, Download, BookOpen, Table, Play, Pause, ExternalLink,
  FileSpreadsheet, Tag, Phone, MapPin, Check, Filter, RefreshCw, Radio, X, Globe, Building2
} from 'lucide-react';
import { supabase, isSupabaseConfigured, checkIfAdmin } from '../supabase';
import { Teaching, Registration, Subscriber, Song, GalleryItem, ChurchEvent, Publication, PublicationType, Branch, HeroImage, HeroSection } from '../types';
import { upcomingMeetings, galleryItems, crossworshipSongsCatalog, ministryBranches, DEFAULT_HOME_HERO_IMAGES, DEFAULT_WHO_WE_ARE_HERO_IMAGES, isEdificeConference2026Teaching, resolveTeachingCoverUrl, normalizePreacherName } from '../data';
import AdminAnalyticsDashboard, { RawMeetingRegistration } from './AdminAnalyticsDashboard';
import {
  isPlaceholderDuration,
  isPlaceholderSize,
  probeRemoteAudioDuration,
  probeRemoteFileSize,
  readTeachingMetaCache,
  writeTeachingMetaCache,
} from './Teachings';

interface CrosswordMediaProps {
  onClose: () => void;
  onNavigateHome: () => void;
}

export default function CrosswordMedia({ onClose, onNavigateHome }: CrosswordMediaProps) {
  // Auth states
  const [session, setSession] = useState<any>(null);
  const [isAdminUser, setIsAdminUser] = useState<boolean>(false);
  const [checkingAuth, setCheckingAuth] = useState<boolean>(true);
  
  // Login form states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  
  // Dashboard states
  const [activeSubTab, setActiveSubTab] = useState<'overview' | 'analytics' | 'hero' | 'songs' | 'teachings' | 'publications' | 'gallery' | 'events' | 'branches' | 'registrations' | 'subscribers' | 'settings' | 'database'>('overview');
  
  // Data lists
  const [teachings, setTeachings] = useState<Teaching[]>([]);
  const [detectedTeachingSizes, setDetectedTeachingSizes] = useState<Record<string, string>>({});
  const [detectedTeachingDurations, setDetectedTeachingDurations] = useState<Record<string, string>>({});
  const cmsMountedRef = useRef<boolean>(true);
  const cmsInFlightSizeRef = useRef<Set<string>>(new Set());
  const cmsInFlightDurationRef = useRef<Set<string>>(new Set());
  const cmsResolvedSizeRef = useRef<Set<string>>(new Set());
  const cmsResolvedDurationRef = useRef<Set<string>>(new Set());
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [rawMeetingRegistrations, setRawMeetingRegistrations] = useState<RawMeetingRegistration[]>([]);
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [dataLoading, setDataLoading] = useState<boolean>(false);

  useEffect(() => {
    cmsMountedRef.current = true;
    return () => {
      cmsMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (teachings.length === 0) return;

    const cache = readTeachingMetaCache();
    const cachedSizesPatch: Record<string, string> = {};
    const cachedDurationsPatch: Record<string, string> = {};
    const sizeQueue: Array<{ id: string; url: string; key: string }> = [];
    const durationQueue: Array<{ id: string; url: string; key: string }> = [];

    for (const t of teachings) {
      const rawUrl = ((t as any).audio_url || t.audioUrl || '').trim();
      if (!rawUrl) continue;
      let url = rawUrl;
      try {
        url = new URL(rawUrl, typeof window !== 'undefined' ? window.location.origin : 'https://localhost').href;
      } catch {
        url = rawUrl.replace(/ /g, '%20');
      }
      const key = `${t.id}:${url}`;
      const cached = cache[url];

      if (cached?.size && !isPlaceholderSize(cached.size)) {
        cachedSizesPatch[t.id] = cached.size;
        cmsResolvedSizeRef.current.add(key);
      } else if (!cmsResolvedSizeRef.current.has(key) && !cmsInFlightSizeRef.current.has(key)) {
        cmsInFlightSizeRef.current.add(key);
        sizeQueue.push({ id: t.id, url, key });
      }

      if (cached?.duration && !isPlaceholderDuration(cached.duration)) {
        cachedDurationsPatch[t.id] = cached.duration;
        cmsResolvedDurationRef.current.add(key);
      } else if (!cmsResolvedDurationRef.current.has(key) && !cmsInFlightDurationRef.current.has(key)) {
        cmsInFlightDurationRef.current.add(key);
        durationQueue.push({ id: t.id, url, key });
      }
    }

    if (Object.keys(cachedSizesPatch).length > 0) {
      setDetectedTeachingSizes((prev) => ({ ...prev, ...cachedSizesPatch }));
    }
    if (Object.keys(cachedDurationsPatch).length > 0) {
      setDetectedTeachingDurations((prev) => ({ ...prev, ...cachedDurationsPatch }));
    }

    if (sizeQueue.length > 0) {
      (async () => {
        const concurrency = 3;
        for (let i = 0; i < sizeQueue.length; i += concurrency) {
          const batch = sizeQueue.slice(i, i + concurrency);
          await Promise.all(
            batch.map(async ({ id, url, key }) => {
              try {
                const sizeResult = await probeRemoteFileSize(url);
                if (sizeResult) {
                  cmsResolvedSizeRef.current.add(key);
                  writeTeachingMetaCache(url, { size: sizeResult });
                  if (cmsMountedRef.current) {
                    setDetectedTeachingSizes((prev) => (prev[id] === sizeResult ? prev : { ...prev, [id]: sizeResult }));
                  }
                }
              } finally {
                cmsInFlightSizeRef.current.delete(key);
              }
            })
          );
        }
      })();
    }

    if (durationQueue.length > 0) {
      (async () => {
        const concurrency = 2;
        for (let i = 0; i < durationQueue.length; i += concurrency) {
          const batch = durationQueue.slice(i, i + concurrency);
          await Promise.all(
            batch.map(async ({ id, url, key }) => {
              try {
                const durationResult = await probeRemoteAudioDuration(url);
                if (durationResult) {
                  cmsResolvedDurationRef.current.add(key);
                  writeTeachingMetaCache(url, { duration: durationResult });
                  if (cmsMountedRef.current) {
                    setDetectedTeachingDurations((prev) =>
                      prev[id] === durationResult ? prev : { ...prev, [id]: durationResult }
                    );
                  }
                }
                const updatedCache = readTeachingMetaCache()[url];
                if (updatedCache?.size && cmsMountedRef.current) {
                  cmsResolvedSizeRef.current.add(key);
                  setDetectedTeachingSizes((prev) =>
                    prev[id] === updatedCache.size ? prev : { ...prev, [id]: updatedCache.size! }
                  );
                }
              } finally {
                cmsInFlightDurationRef.current.delete(key);
              }
            })
          );
        }
      })();
    }
  }, [teachings]);

  // Delete tracking states
  const [deletingSermonId, setDeletingSermonId] = useState<string | null>(null);
  const [deletingPubId, setDeletingPubId] = useState<string | null>(null);
  const [deletingGalleryId, setDeletingGalleryId] = useState<string | null>(null);
  const [deletingEventId, setDeletingEventId] = useState<string | null>(null);
  const [deletingRegId, setDeletingRegId] = useState<string | null>(null);
  const [deletingHeroId, setDeletingHeroId] = useState<string | null>(null);
  const [deletingSubId, setDeletingSubId] = useState<string | null>(null);
  const [deletingBranchId, setDeletingBranchId] = useState<string | null>(null);

  // Audio preview playback state
  const [playingAudioUrl, setPlayingAudioUrl] = useState<string | null>(null);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

  // Registrations Filter & Data Board states
  const [exportingCsv, setExportingCsv] = useState<boolean>(false);
  const [exportingExcel, setExportingExcel] = useState<boolean>(false);
  const [regFilterEvent, setRegFilterEvent] = useState<string>('all');
  const [regFilterBranch, setRegFilterBranch] = useState<string>('all');
  const [regFilterMode, setRegFilterMode] = useState<string>('all');
  const [selectedAttendeeDetail, setSelectedAttendeeDetail] = useState<any | null>(null);
  const [regStatusMap, setRegStatusMap] = useState<{ [id: string]: string }>(() => {
    try {
      const saved = localStorage.getItem('gec_reg_status_map');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // Publications states
  const [publicationsList, setPublicationsList] = useState<Publication[]>([]);
  const [pubTitle, setPubTitle] = useState('');
  const [pubAuthor, setPubAuthor] = useState('Abiodun Adebayo');
  const [pubMonth, setPubMonth] = useState<string>(() => {
    const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return months[new Date().getMonth()];
  });
  const [pubType, setPubType] = useState<PublicationType>('bulletin');
  const [pubDescription, setPubDescription] = useState('');
  const [pubCoverUrl, setPubCoverUrl] = useState('');
  const [pubCoverFile, setPubCoverFile] = useState<File | null>(null);
  const pubCoverInputRef = useRef<HTMLInputElement>(null);
  const [pubYear, setPubYear] = useState<number>(new Date().getFullYear());
  const [pubFileUrl, setPubFileUrl] = useState('');
  const [pubFile, setPubFile] = useState<File | null>(null);
  const [uploadingPub, setUploadingPub] = useState(false);
  const [pubUploadProgress, setPubUploadProgress] = useState(0);
  const [pubError, setPubError] = useState<string | null>(null);
  const [pubSuccess, setPubSuccess] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);
  const pubFileInputRef = useRef<HTMLInputElement>(null);

  // Songs states
  const [songsList, setSongsList] = useState<Song[]>([]);
  const [deletingSongId, setDeletingSongId] = useState<string | null>(null);
  const [songTitle, setSongTitle] = useState('');
  const [songArtist, setSongArtist] = useState('');
  const [songAlbum, setSongAlbum] = useState('');
  const [songCoverUrl, setSongCoverUrl] = useState('');
  const [songLyricsFile, setSongLyricsFile] = useState<File | null>(null);
  const [songAudioUrl, setSongAudioUrl] = useState('');
  const [songFile, setSongFile] = useState<File | null>(null);
  const [uploadingSong, setUploadingSong] = useState(false);
  const [songUploadProgress, setSongUploadProgress] = useState(0);
  const [songError, setSongError] = useState<string | null>(null);
  const [songSuccess, setSongSuccess] = useState<string | null>(null);
  const [copiedSongSql, setCopiedSongSql] = useState(false);
  const songFileInputRef = useRef<HTMLInputElement>(null);

  // Gallery states
  const [galleryList, setGalleryList] = useState<GalleryItem[]>(() => {
    try {
      const saved = localStorage.getItem('gec_user_uploaded_gallery');
      return saved ? JSON.parse(saved) : galleryItems;
    } catch {
      return galleryItems;
    }
  });
  const [galleryTitle, setGalleryTitle] = useState('');
  const [galleryDesc, setGalleryDesc] = useState('');
  const [galleryCategory, setGalleryCategory] = useState<'Worship' | 'Preaching' | 'Outreach' | 'Community' | 'Reboot Camp'>('Worship');
  const [galleryImageUrl, setGalleryImageUrl] = useState('');

  // Events states
  const [eventsList, setEventsList] = useState<ChurchEvent[]>(() => {
    try {
      const saved = localStorage.getItem('gec_upcoming_meetings');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const active = parsed.filter((e: ChurchEvent) => e.id !== 'edifice-conference-2026');
          return active.length > 0 ? active : upcomingMeetings;
        }
      }
      return upcomingMeetings;
    } catch {
      return upcomingMeetings;
    }
  });
  const [eventTitleInput, setEventTitleInput] = useState('');
  const [eventDateInput, setEventDateInput] = useState('');
  const [eventTimeInput, setEventTimeInput] = useState('');
  const [eventLocationInput, setEventLocationInput] = useState('');
  const [eventModeInput, setEventModeInput] = useState<'physical' | 'virtual' | 'hybrid'>('physical');
  const [eventBannerInput, setEventBannerInput] = useState('');
  const [eventDescriptionInput, setEventDescriptionInput] = useState('');
  const [eventSpeakerInput, setEventSpeakerInput] = useState('');
  const [regViewMode, setRegViewMode] = useState<'table' | 'charts'>('table');
  const [selectedRegAttendee, setSelectedRegAttendee] = useState<any | null>(null);
  const [regBranchFilter, setRegBranchFilter] = useState<string>('ALL');
  const [regModeFilter, setRegModeFilter] = useState<string>('ALL');
  const [regEventFilter, setRegEventFilter] = useState<string>('ALL');

  const handleStatusChange = (regId: string, newStatus: string) => {
    setRegStatusMap(prev => {
      const updated = { ...prev, [regId]: newStatus };
      try {
        localStorage.setItem('gec_reg_status_map', JSON.stringify(updated));
      } catch (e) {
        console.error('Failed to save status map', e);
      }
      return updated;
    });
  };

  // Site Settings states
  const [churchNameSetting, setChurchNameSetting] = useState(() => localStorage.getItem('gec_setting_church_name') || "God's Edifice Church");
  const [residentPastorSetting, setResidentPastorSetting] = useState(() => localStorage.getItem('gec_setting_pastor') || "Pastor Abiodun Adebayo");
  const [pastorPhotoSetting, setPastorPhotoSetting] = useState(() => localStorage.getItem('gec_setting_pastor_photo') || "https://images.unsplash.com/photo-1560250097-0b93528c311a?q=80&w=400&auto=format&fit=crop");
  const [contactEmailSetting, setContactEmailSetting] = useState(() => localStorage.getItem('gec_setting_email') || "contact@godsedifice.org");
  const [contactPhoneSetting, setContactPhoneSetting] = useState(() => localStorage.getItem('gec_setting_phone') || "+234 803 111 2222");
  
  // Form states for uploading sermon
  const [sermonTitle, setSermonTitle] = useState('');
  const [sermonSpeaker, setSermonSpeaker] = useState('');
  const [sermonCategory, setSermonCategory] = useState('Edifice Conference');
  const [sermonDuration, setSermonDuration] = useState('');
  const [sermonFileSize, setSermonFileSize] = useState('');
  const [sermonDate, setSermonDate] = useState(new Date().toISOString().split('T')[0]);
  const [coverUrl, setCoverUrl] = useState('');
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadingSermon, setUploadingSermon] = useState<boolean>(false);
  const [formSuccess, setFormSuccess] = useState('');
  const [formError, setFormError] = useState('');
  
  // Search terms
  const [searchTerm, setSearchTerm] = useState('');
  
  // Ref for file input
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Branch Management States
  const [branchesList, setBranchesList] = useState<Branch[]>(() => {
    try {
      const cached = localStorage.getItem('gec_branch_image_overrides');
      if (cached) {
        const overrides = JSON.parse(cached);
        return ministryBranches.map(b => ({
          ...b,
          imageUrl: overrides[b.id] || b.imageUrl || b.pastorPhoto,
          pastorPhoto: overrides[b.id] || b.pastorPhoto
        }));
      }
    } catch {}
    return ministryBranches;
  });
  const [selectedBranchId, setSelectedBranchId] = useState<string>(ministryBranches[0]?.id || 'gec-onikolobo');
  const [branchImageFile, setBranchImageFile] = useState<File | null>(null);
  const [branchImagePreview, setBranchImagePreview] = useState<string | null>(null);
  const [uploadingBranchImage, setUploadingBranchImage] = useState<boolean>(false);
  const [branchUploadProgress, setBranchUploadProgress] = useState<number>(0);
  const [branchImageError, setBranchImageError] = useState<string | null>(null);
  const [branchImageSuccess, setBranchImageSuccess] = useState<string | null>(null);
  const [copiedBranchSql, setCopiedBranchSql] = useState<boolean>(false);
  const branchFileInputRef = useRef<HTMLInputElement>(null);

  // Hero Images Management States
  const [heroImagesList, setHeroImagesList] = useState<HeroImage[]>(() => {
    try {
      const cached = localStorage.getItem('gec_hero_images_catalog');
      if (cached) return JSON.parse(cached);
    } catch {}
    return [...DEFAULT_HOME_HERO_IMAGES, ...DEFAULT_WHO_WE_ARE_HERO_IMAGES];
  });
  const [heroSectionFilter, setHeroSectionFilter] = useState<'all' | 'home' | 'who_we_are'>('all');
  const [uploadHeroSection, setUploadHeroSection] = useState<HeroSection>('home');
  const [uploadHeroTitle, setUploadHeroTitle] = useState('');
  const [uploadHeroAlt, setUploadHeroAlt] = useState('');
  const [uploadHeroFile, setUploadHeroFile] = useState<File | null>(null);
  const [uploadHeroPreview, setUploadHeroPreview] = useState<string | null>(null);
  const [uploadingHero, setUploadingHero] = useState<boolean>(false);
  const [uploadHeroProgress, setUploadHeroProgress] = useState<number>(0);
  const [heroError, setHeroError] = useState<string | null>(null);
  const [heroSuccess, setHeroSuccess] = useState<string | null>(null);
  const [seedingHero, setSeedingHero] = useState<boolean>(false);
  const [copiedHeroSql, setCopiedHeroSql] = useState<boolean>(false);
  const heroFileInputRef = useRef<HTMLInputElement>(null);

  // Monitor Supabase Auth state
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setCheckingAuth(false);
      setIsAdminUser(false);
      return;
    }

    // Always fetch active Supabase Auth session
    supabase.auth.getSession().then(({ data: { session } }: any) => {
      setSession(session);
      if (session?.user) {
        localStorage.setItem('gec_admin_authenticated', 'true');
        verifyAdminAccess(session.user.id, session.user.email);
      } else {
        localStorage.removeItem('gec_admin_authenticated');
        setIsAdminUser(false);
        setCheckingAuth(false);
      }
    }).catch((err: any) => {
      console.warn('Error fetching Supabase session:', err);
      localStorage.removeItem('gec_admin_authenticated');
      setIsAdminUser(false);
      setCheckingAuth(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event: any, session: any) => {
      setSession(session);
      if (session?.user) {
        localStorage.setItem('gec_admin_authenticated', 'true');
        verifyAdminAccess(session.user.id, session.user.email);
      } else {
        localStorage.removeItem('gec_admin_authenticated');
        setIsAdminUser(false);
        setCheckingAuth(false);
      }
    }) || { data: { subscription: null } };

    return () => {
      subscription?.unsubscribe();
    };
  }, []);

  // Check admin status
  const verifyAdminAccess = async (userId: string, userEmail: string | undefined) => {
    setCheckingAuth(true);
    
    const isDeveloper = userEmail?.toLowerCase() === 'boluakintola@gmail.com';
    const isAdmin = await checkIfAdmin(userId);
    
    if (isAdmin || isDeveloper) {
      setIsAdminUser(true);
      setCheckingAuth(false);
      fetchDashboardData();
    } else {
      setIsAdminUser(false);
      setCheckingAuth(false);
    }
  };

  // Fetch Songs strictly from Supabase public."Songs" table
const fetchCloudSongs = async () => {
  if (!supabase) return;

  try {
    const { data: songsData, error: songsError } = await supabase
      .from('Songs')
      .select('*')
      .order('created_at', { ascending: false });

    if (songsError) {
      console.error('Supabase fetch failure from Songs table in Admin:', songsError);
      return;
    }

    if (songsData) {
      const mappedSongs: Song[] = songsData.map((s: any) => ({
        id: s.id,
        title: s.title || '',
        artist: s.artist || 'Crossworship',
        album: s.album || 'Edifice Anthem Single',
        duration: s.duration || '4:30',
        audioUrl: s.audio_url || '',
        coverUrl: s.artwork || '',
        lyrics: s.description || '',
        lyricsPdfUrl: s.lyrics_pdf_url || '',
        downloads: s.downloads || 0,
        uploadedByUser: true
      }));

      setSongsList(mappedSongs);
    }
  } catch (err) {
    console.error('Failed to fetch songs from Supabase in Admin:', err);
  }
};

  // Fetch publications from Supabase
  const fetchCloudPublications = async () => {
    if (!supabase || !isSupabaseConfigured) return;
    try {
      const { data, error } = await supabase
        .from('publications')
        .select('*')
        .order('publish_year', { ascending: false });

      if (error) {
        console.error('Failed to fetch publications from Supabase in Admin:', error);
        return;
      }

      if (data) {
        const mappedPubs: Publication[] = data.map((pub: any) => ({
          id: pub.id,
          title: pub.title || '',
          type: pub.type || 'bulletin',
          author: pub.author || '',
          description: pub.description || '',
          coverUrl: pub.cover_url || '',
          month: pub.month || '',
          publishYear: pub.publish_year || new Date().getFullYear(),
          fileUrl: pub.file_url || '',
        }));
        setPublicationsList(mappedPubs);
      }
    } catch (err) {
      console.error('Failed to fetch publications from Supabase in Admin:', err);
    }
  };

  // Fetch branch images overrides from Supabase
  const fetchCloudBranches = async () => {
    if (!supabase || !isSupabaseConfigured) return;
    try {
      const { data, error } = await supabase
        .from('branches')
        .select('id, name, image_url, pastor_photo');

      if (!error && data && data.length > 0) {
        const map: { [id: string]: string } = {};
        data.forEach((item: any) => {
          const url = item.image_url || item.pastor_photo;
          if (url) {
            map[item.id] = url;
          }
        });
        try {
          localStorage.setItem('gec_branch_image_overrides', JSON.stringify(map));
        } catch {}
        setBranchesList(prev => prev.map(b => ({
          ...b,
          imageUrl: map[b.id] || b.imageUrl || b.pastorPhoto,
          pastorPhoto: map[b.id] || b.pastorPhoto
        })));
      }
    } catch (err) {
      console.warn('Could not fetch branches from Supabase in Admin:', err);
    }
  };

  // Fetch hero images strictly with section categorization from Supabase
  const fetchCloudHeroImages = async () => {
    if (!supabase || !isSupabaseConfigured) return;
    try {
      const { data, error } = await supabase
        .from('hero_images')
        .select('*')
        .order('display_order', { ascending: true });

      if (!error && data && data.length > 0) {
        const mapped: HeroImage[] = data.map((item: any) => ({
          id: item.id,
          section: (item.section === 'who_we_are' ? 'who_we_are' : 'home') as HeroSection,
          imageUrl: item.image_url,
          title: item.title,
          altText: item.alt_text || item.title,
          displayOrder: item.display_order ?? 0,
          createdAt: item.created_at,
        }));
        setHeroImagesList(mapped);
        localStorage.setItem('gec_hero_images_catalog', JSON.stringify(mapped));
      }
    } catch (err) {
      console.warn('Could not fetch hero_images from Supabase in Admin:', err);
    }
  };

  const handleHeroFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setHeroError('Image file size exceeds 10 MB limit.');
      return;
    }
    setHeroError(null);
    setHeroSuccess(null);
    setUploadHeroFile(file);
    const reader = new FileReader();
    reader.onloadend = () => {
      setUploadHeroPreview(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleUploadHeroImage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadHeroFile) {
      setHeroError('Please choose an image file to upload.');
      return;
    }
    if (!supabase) {
      setHeroError('Supabase is not configured.');
      return;
    }

    try {
      setUploadingHero(true);
      setUploadHeroProgress(20);
      setHeroError(null);
      setHeroSuccess(null);

      const cleanFileName = uploadHeroFile.name.replace(/[^a-zA-Z0-9.-]/g, '_');
      const storagePath = `${uploadHeroSection}/${Date.now()}_${cleanFileName}`;

      setUploadHeroProgress(45);
      const { error: uploadErr } = await supabase.storage
        .from('hero-images')
        .upload(storagePath, uploadHeroFile, {
          cacheControl: '3600',
          upsert: false,
          contentType: uploadHeroFile.type || 'image/jpeg'
        });

      if (uploadErr) {
        throw new Error(`Storage upload failed: ${uploadErr.message}`);
      }

      setUploadHeroProgress(70);
      const { data: urlData } = supabase.storage
        .from('hero-images')
        .getPublicUrl(storagePath);

      const publicUrl = urlData?.publicUrl;
      if (!publicUrl) {
        throw new Error('Failed to obtain public URL for uploaded hero image.');
      }

      setUploadHeroProgress(85);
      const nextOrder = heroImagesList.filter(img => img.section === uploadHeroSection).length + 1;
      const newHeroImage: HeroImage = {
        id: `hero-${uploadHeroSection}-${Date.now()}`,
        section: uploadHeroSection,
        imageUrl: publicUrl,
        title: uploadHeroTitle.trim() || (uploadHeroSection === 'home' ? "God's Edifice Church Worship" : "God's Edifice Church Family"),
        altText: uploadHeroAlt.trim() || uploadHeroTitle.trim() || (uploadHeroSection === 'home' ? "God's Edifice Church Worship Atmosphere" : "God's Edifice Church Family"),
        displayOrder: nextOrder,
        createdAt: new Date().toISOString()
      };

      // Upsert into Supabase hero_images table
      const { error: dbErr } = await supabase
        .from('hero_images')
        .upsert({
          id: newHeroImage.id,
          section: newHeroImage.section,
          image_url: newHeroImage.imageUrl,
          title: newHeroImage.title,
          alt_text: newHeroImage.altText,
          display_order: newHeroImage.displayOrder,
          updated_at: new Date().toISOString()
        }, { onConflict: 'id' });

      if (dbErr) {
        console.warn('Supabase DB upsert hero_images note:', dbErr);
      }

      // Update local catalog
      const updated = [...heroImagesList, newHeroImage];
      setHeroImagesList(updated);
      localStorage.setItem('gec_hero_images_catalog', JSON.stringify(updated));

      // Broadcast update event so Home and Who We Are components refresh instantly
      window.dispatchEvent(new CustomEvent('gec_hero_images_updated'));

      setHeroSuccess(`Successfully uploaded image and assigned strictly to "${uploadHeroSection === 'home' ? 'Home' : 'Who We Are'}" hero section!`);
      setUploadHeroFile(null);
      setUploadHeroPreview(null);
      setUploadHeroTitle('');
      setUploadHeroAlt('');
      if (heroFileInputRef.current) heroFileInputRef.current.value = '';
      setUploadHeroProgress(100);
    } catch (err: any) {
      setHeroError(err?.message || 'Failed to upload hero image.');
    } finally {
      setUploadingHero(false);
    }
  };

  const handleSwitchHeroSection = async (img: HeroImage, targetSection: HeroSection) => {
    try {
      const updated = heroImagesList.map(item => {
        if (item.id === img.id) {
          return { ...item, section: targetSection };
        }
        return item;
      });
      setHeroImagesList(updated);
      localStorage.setItem('gec_hero_images_catalog', JSON.stringify(updated));

      if (supabase && isSupabaseConfigured) {
        await supabase
          .from('hero_images')
          .update({ section: targetSection, updated_at: new Date().toISOString() })
          .eq('id', img.id);
      }

      window.dispatchEvent(new CustomEvent('gec_hero_images_updated'));
      setHeroSuccess(`Image moved strictly to "${targetSection === 'home' ? 'Home' : 'Who We Are'}" section!`);
      setTimeout(() => setHeroSuccess(null), 3000);
    } catch (err: any) {
      setHeroError(`Failed to update section: ${err?.message || 'Error'}`);
    }
  };

  const handleDeleteHeroImage = async (img: HeroImage) => {
    if (!window.confirm(`Are you sure you want to remove this hero image from ${img.section === 'home' ? 'Home' : 'Who We Are'}?`)) {
      return;
    }
    try {
      setDeletingHeroId(img.id);
      const updated = heroImagesList.filter(item => item.id !== img.id);
      setHeroImagesList(updated);
      localStorage.setItem('gec_hero_images_catalog', JSON.stringify(updated));

      if (supabase && isSupabaseConfigured) {
        await supabase
          .from('hero_images')
          .delete()
          .eq('id', img.id);
      }

      window.dispatchEvent(new CustomEvent('gec_hero_images_updated'));
      setHeroSuccess('Hero image removed successfully.');
      setTimeout(() => setHeroSuccess(null), 3000);
    } catch (err: any) {
      setHeroError(`Failed to delete: ${err?.message || 'Error'}`);
    } finally {
      setDeletingHeroId(null);
    }
  };

  const handleSyncSeedHeroToSupabase = async () => {
    if (!supabase) return;
    setSeedingHero(true);
    setHeroError(null);
    setHeroSuccess(null);
    try {
      const records = heroImagesList.map(img => ({
        id: img.id,
        section: img.section,
        image_url: img.imageUrl,
        title: img.title || '',
        alt_text: img.altText || '',
        display_order: img.displayOrder || 0,
        updated_at: new Date().toISOString()
      }));

      const { error } = await supabase
        .from('hero_images')
        .upsert(records, { onConflict: 'id' });

      if (error) throw error;
      setHeroSuccess('Synced all hero images directly into Supabase database table!');
      setTimeout(() => setHeroSuccess(null), 4000);
    } catch (err: any) {
      if (err?.message?.includes('schema cache') || err?.code === 'PGRST205') {
        setHeroError('Supabase table "public.hero_images" not yet created. Run the SQL snippet in the "DATABASE SETUP" tab to provision it.');
      } else {
        setHeroError(`Sync error: ${err?.message || 'Check database permissions'}`);
      }
    } finally {
      setSeedingHero(false);
    }
  };

  // Sync songs, publications, branches, and hero images across tabs and listen for changes
  useEffect(() => {
    // Clear stale localStorage so old items never resurrect
    try {
      localStorage.removeItem('gec_user_uploaded_songs');
      localStorage.removeItem('gec_songs_catalog');
      localStorage.removeItem('gec_publications_catalog');
    } catch (e) {
      // Ignore
    }

    fetchCloudSongs();
    fetchCloudPublications();
    fetchCloudBranches();
    fetchCloudHeroImages();

    const handleSongsUpdate = () => {
      fetchCloudSongs();
    };

    const handlePubsUpdate = () => {
      fetchCloudPublications();
    };

    const handleBranchesUpdate = () => {
      fetchCloudBranches();
    };

    const handleHeroUpdate = () => {
      fetchCloudHeroImages();
    };

    window.addEventListener('gec_songs_updated', handleSongsUpdate);
    window.addEventListener('gec_publications_updated', handlePubsUpdate);
    window.addEventListener('gec_branches_updated', handleBranchesUpdate);
    window.addEventListener('gec_hero_images_updated', handleHeroUpdate);
    return () => {
      window.removeEventListener('gec_songs_updated', handleSongsUpdate);
      window.removeEventListener('gec_publications_updated', handlePubsUpdate);
      window.removeEventListener('gec_branches_updated', handleBranchesUpdate);
      window.removeEventListener('gec_hero_images_updated', handleHeroUpdate);
    };
  }, []);

  // Fetch all Supabase data
  const fetchDashboardData = async () => {
    if (!supabase) return;
    setDataLoading(true);
    try {
      // Fetch Songs, Branches & Hero Images
      await fetchCloudSongs();
      await fetchCloudBranches();
      await fetchCloudHeroImages();

      // 1. Fetch Sermons / Teachings
      const { data: teachingsData, error: tError } = await supabase
        .from('teachings')
        .select('*')
        .order('created_at', { ascending: false });
      
      if (!tError && teachingsData) {
        // Map database naming (snake_case) to client structure (camelCase)
        const mappedTeachings: Teaching[] = teachingsData.map((t: any) => ({
          id: t.id,
          title: t.title,
          preacher: normalizePreacherName(t.preacher || t.speaker),
          series: t.series || t.category || 'Sermon',
          duration: t.duration || '',
          date: t.date,
          description: t.description || 'Systematic theological sermon.',
          audioUrl: t.audio_url || t.audioUrl || '',
          coverUrl: resolveTeachingCoverUrl(t, 'https://images.unsplash.com/photo-1507679799987-c73779587ccf?q=80&w=600&auto=format&fit=crop'),
          downloadCount: t.download_count || t.downloadCount || 0,
          size: t.size || ''
        }));
        setTeachings(mappedTeachings);
      }

      // 2. Fetch Registrations from Supabase
      const { data: meetingRegsData, error: mError } = await supabase
        .from('meeting_registrations')
        .select('*')
        .order('created_at', { ascending: false });

      if (meetingRegsData) {
        setRawMeetingRegistrations(meetingRegsData);
      }

      const { data: regsData, error: rError } = await supabase
        .from('registrations')
        .select('*')
        .order('created_at', { ascending: false });

      // Every registration record in the database is an individual person,
      // even when multiple people share the same family or organizational email address.
      // Deduplication is strictly based on the unique database record ID.
      const allRegs: Registration[] = [];
      const seenRecordIds = new Set<string>();

      // 1. Process all records from meeting_registrations (primary church conference table)
      if (meetingRegsData && meetingRegsData.length > 0) {
        for (const m of meetingRegsData) {
          const recId = String(m.id ?? '');
          if (recId) seenRecordIds.add(recId);

          const firstName = m.first_name || '';
          const surname = m.surname || '';
          const fullName = `${firstName} ${surname}`.trim() || 'Church Attendee';
          const isVirtual = (m.address && m.address.toLowerCase().includes('online')) || 
                            (m.nearest_branch && m.nearest_branch.toLowerCase().includes('online'));

          allRegs.push({
            id: recId || `mreg-${m.email || 'attendee'}-${Math.random().toString(36).substring(2, 9)}`,
            eventId: 'edifice-conference-2026',
            eventTitle: "God's Edifice Church Conference",
            eventDate: m.meeting_date || '2026-10-01',
            eventLocation: m.address || m.nearest_branch || 'Lekki HQ',
            userName: fullName,
            firstName: firstName,
            surname: surname,
            userEmail: m.email || '',
            userPhone: m.phone_number || '',
            userBranch: m.nearest_branch || 'Lekki HQ',
            ticketCode: `GEC-${Math.floor(100000 + Math.random() * 900000)}`,
            registrationDate: m.created_at || m.meeting_date || new Date().toISOString(),
            mode: isVirtual ? 'virtual' : 'physical',
            address: m.address || '',
            ageRange: m.age || '',
            gender: m.gender || '',
            expectations: m.expecations_prayer_request || '',
            howHeard: m.how_you_heard || ''
          });
        }
      }

      // 2. Incorporate legacy registrations if any, ensuring no ID collision
      if (!rError && regsData && regsData.length > 0) {
        for (const r of regsData) {
          const recId = String(r.id ?? '');
          if (!recId || !seenRecordIds.has(recId)) {
            if (recId) seenRecordIds.add(recId);

            const firstName = r.first_name || '';
            const surname = r.surname || '';
            const fullName = r.user_name || r.userName || `${firstName} ${surname}`.trim() || 'Church Attendee';

            allRegs.push({
              id: recId || `reg-${Math.random().toString(36).substring(2, 9)}`,
              eventId: r.event_id || r.eventId || 'edifice-conference-2026',
              eventTitle: r.event_title || r.eventTitle || r.event_name || r.eventName || "God's Edifice Church Conference",
              eventDate: r.event_date || r.eventDate || '2026-10-01',
              eventLocation: r.event_location || r.eventLocation || 'Lekki HQ',
              userName: fullName,
              firstName: firstName,
              surname: surname,
              userEmail: r.user_email || r.userEmail || r.email || '',
              userPhone: r.user_phone || r.userPhone || r.phone || '',
              userBranch: r.user_branch || r.userBranch || r.location || 'Lekki HQ',
              ticketCode: r.ticket_code || r.ticketCode || `GEC-${Math.floor(100000 + Math.random() * 900000)}`,
              registrationDate: r.registration_date || r.registrationDate || r.created_at || new Date().toISOString(),
              mode: (r.mode as 'physical' | 'virtual') || 'physical'
            });
          }
        }
      }

      setRegistrations(allRegs);

      // 3. Fetch Subscribers
      const { data: subsData, error: sError } = await supabase
        .from('subscribers')
        .select('*')
        .order('subscribed_at', { ascending: false });
      
      if (!sError && subsData) {
        const mappedSubs: Subscriber[] = subsData.map((s: any) => ({
          id: s.id,
          email: s.email,
          subscribedAt: s.subscribed_at
        }));
        setSubscribers(mappedSubs);
      }

    } catch (err) {
      console.error('Failed to fetch dashboard data', err);
    } finally {
      setDataLoading(false);
    }
  };

  // Handle Login & Signup
  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isSupabaseConfigured || !supabase) {
      setAuthError('Supabase is not configured yet. Please configure the environment variables.');
      return;
    }

    setAuthError('');
    setAuthLoading(true);

    try {
      if (authMode === 'login') {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password
        });
        if (error) throw error;
        if (data?.session) {
          localStorage.setItem('gec_admin_authenticated', 'true');
          setSession(data.session);
          setIsAdminUser(true);
        }
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password
        });
        if (error) throw error;
        setAuthError('Registration successful! Please sign in.');
        setAuthMode('login');
      }
    } catch (err: any) {
      setAuthError(err.message || 'Authentication failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    localStorage.removeItem('gec_admin_authenticated');
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch (err) {
        console.error('Sign out error', err);
      }
    }
    setSession(null);
    setIsAdminUser(false);
    if (window.location.pathname !== '/crosswordmedia') {
      window.history.pushState(null, '', '/crosswordmedia');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  };

  // Handle File Upload and Sermon Metadata Save
  const handleSermonUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    if (!sermonTitle || !sermonSpeaker) {
      setFormError('Please fill in Title and Speaker.');
      return;
    }
    if (!audioFile) {
      setFormError('Please select an audio file to upload.');
      return;
    }

    setFormError('');
    setFormSuccess('');
    setUploadingSermon(true);
    setUploadProgress(10);

    try {
      // 1. Upload audio file to Supabase Storage
      const fileExt = audioFile.name.split('.').pop();
      const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}.${fileExt}`;
      const filePath = fileName;

      setUploadProgress(20);
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from('Teachings')
        .upload(filePath, audioFile, {
          cacheControl: '3600',
          upsert: false
        });

      if (uploadError) throw uploadError;
      setUploadProgress(60);

      // 2. Get Public URL of uploaded file
      const { data: { publicUrl } } = supabase.storage
        .from('Teachings')
        .getPublicUrl(filePath);

      setUploadProgress(80);

      // 3. Save Metadata to teachings table in Database
      const newSermonId = `sermon-${Date.now()}`;
      const coverImage = coverUrl.trim() || 'https://images.unsplash.com/photo-1507679799987-c73779587ccf?q=80&w=600&auto=format&fit=crop';

      const payload: Record<string, any> = {
        id: newSermonId,
        title: sermonTitle,
        speaker: sermonSpeaker,
        category: sermonCategory,
        duration: sermonDuration.trim(),
        date: sermonDate,
        audio_url: publicUrl,
        cover_url: coverImage,
        created_at: new Date().toISOString()
      };
      if (sermonFileSize) {
        payload.size = sermonFileSize;
      }

      let { error: dbError } = await supabase
        .from('teachings')
        .insert([payload]);

      // Retry without size if the remote teachings table does not yet have a size column
      if (dbError && payload.size && String(dbError.message || '').toLowerCase().includes('size')) {
        const { size: _ignoredSize, ...payloadWithoutSize } = payload;
        const retryRes = await supabase
          .from('teachings')
          .insert([payloadWithoutSize]);
        dbError = retryRes.error;
      }

      if (dbError) throw dbError;

      setUploadProgress(100);
      setFormSuccess('Sermon dynamic upload succeeded! File and metadata saved in Supabase.');
      
      // Reset form
      setSermonTitle('');
      setSermonSpeaker('');
      setSermonDuration('');
      setSermonFileSize('');
      setCoverUrl('');
      setAudioFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';

      // Reload list
      fetchDashboardData();
      window.dispatchEvent(new Event('gec_teachings_updated'));

    } catch (err: any) {
      console.error('Upload failed:', err);
      setFormError(`Upload Failed: ${err.message || 'Make sure the "Teachings" bucket is public and the "teachings" table exists.'}`);
    } finally {
      setUploadingSermon(false);
      setTimeout(() => setUploadProgress(0), 1000);
    }
  };

  // Storage URL parsing and safe file deletion helper
  const extractStorageInfo = (url?: string | null) => {
    if (!url || typeof url !== 'string') return null;
    try {
      const cleanUrl = url.split('?')[0].trim();
      const publicMarker = '/storage/v1/object/public/';
      const authMarker = '/storage/v1/object/authenticated/';
      
      let remainder = '';
      if (cleanUrl.includes(publicMarker)) {
        remainder = cleanUrl.split(publicMarker)[1];
      } else if (cleanUrl.includes(authMarker)) {
        remainder = cleanUrl.split(authMarker)[1];
      }

      if (remainder) {
        const slashIndex = remainder.indexOf('/');
        if (slashIndex !== -1) {
          const bucket = decodeURIComponent(remainder.substring(0, slashIndex));
          const path = decodeURIComponent(remainder.substring(slashIndex + 1));
          if (bucket && path) {
            return { bucket, path };
          }
        }
      }
    } catch (e) {
      console.warn('Error parsing storage URL:', e);
    }
    return null;
  };

  const safeDeleteStorageFile = async (url?: string | null, fallbackBucket?: string) => {
    if (!supabase || !url || typeof url !== 'string') return;
    const storageInfo = extractStorageInfo(url);
    if (storageInfo) {
      try {
        await supabase.storage.from(storageInfo.bucket).remove([storageInfo.path]);
      } catch (e) {
        console.warn(`Could not delete storage file from ${storageInfo.bucket}:`, e);
      }
    } else if (fallbackBucket) {
      const marker = `/${fallbackBucket}/`;
      if (url.includes(marker)) {
        try {
          const path = decodeURIComponent(url.split(marker)[1].split('?')[0]);
          if (path) {
            await supabase.storage.from(fallbackBucket).remove([path]);
          }
        } catch (e) {
          console.warn(`Could not delete storage file from fallback bucket ${fallbackBucket}:`, e);
        }
      }
    }
  };

  // Delete sermon
  const handleDeleteSermon = async (id: string, audioUrl?: string) => {
    if (!confirm('Are you sure you want to permanently delete this teaching and its audio file from the website?')) {
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      alert('Supabase is not configured. Please check your credentials.');
      return;
    }

    setDeletingSermonId(id);

    try {
      // Find teaching details to check audioUrl and coverUrl
      const sermon = teachings.find(t => t.id === id);
      const targetAudioUrl = audioUrl || sermon?.audioUrl || '';
      const targetCoverUrl = sermon?.coverUrl || '';

      // 1. Delete audio file from storage (Try Teachings, sermons, and auto-detected bucket)
      if (targetAudioUrl) {
        await safeDeleteStorageFile(targetAudioUrl, 'Teachings');
        if (targetAudioUrl.includes('/sermons/')) {
          await safeDeleteStorageFile(targetAudioUrl, 'sermons');
        }
      }

      // 2. Delete cover file from storage if stored in Supabase storage
      if (targetCoverUrl && (targetCoverUrl.includes('/storage/v1/object/public/') || targetCoverUrl.includes('/Teachings/') || targetCoverUrl.includes('/sermons/'))) {
        await safeDeleteStorageFile(targetCoverUrl, 'Teachings');
      }

      // 3. Delete from database table
      const { error: dbError } = await supabase
        .from('teachings')
        .delete()
        .eq('id', id);

      if (dbError) {
        throw new Error(dbError.message || 'Failed to delete sermon from database.');
      }

      // 4. Update UI State only after database deletion succeeds
      setTeachings(prev => prev.filter(t => t.id !== id));

      // 5. Clean up localStorage cache
      try {
        const saved = localStorage.getItem('gec_teachings_catalog');
        if (saved) {
          const parsed = JSON.parse(saved);
          const updated = parsed.filter((t: any) => t.id !== id);
          localStorage.setItem('gec_teachings_catalog', JSON.stringify(updated));
        }
      } catch {}

      window.dispatchEvent(new Event('gec_teachings_updated'));
      alert('Teaching and associated audio file deleted successfully.');

    } catch (err: any) {
      console.error('Delete sermon error:', err);
      alert(`Delete failed: ${err?.message || err}`);
    } finally {
      setDeletingSermonId(null);
    }
  };

  // Delete Subscriber
  const handleDeleteSub = async (id: string) => {
    if (!confirm('Are you sure you want to permanently remove this subscriber from the mailing list?')) {
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      alert('Supabase is not configured. Please check your credentials.');
      return;
    }

    setDeletingSubId(id);

    try {
      const { error } = await supabase
        .from('subscribers')
        .delete()
        .eq('id', id);

      if (error) {
        throw new Error(error.message || 'Failed to remove subscriber from database.');
      }

      setSubscribers(prev => prev.filter(s => s.id !== id));
      alert('Subscriber removed successfully.');
    } catch (err: any) {
      console.error('Delete subscriber error:', err);
      alert(`Failed to delete subscriber: ${err?.message || err}`);
    } finally {
      setDeletingSubId(null);
    }
  };

  // Delete Registration
 const handleDeleteReg = async (id: string) => {
  if (!supabase) return;

  if (!confirm('Remove this registration record?')) return;

  try {
    // Delete ONLY from meeting_registrations
    const { error } = await supabase
      .from('meeting_registrations')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Meeting registration DELETE failed:', error);
      alert(`Delete failed: ${error.message}`);
      return;
    }

    // Only update the UI after Supabase confirms deletion
    setRegistrations(prev => prev.filter(r => r.id !== id));
    setRawMeetingRegistrations(prev => prev.filter(r => r.id !== id));

    alert('Registration deleted successfully.');

  } catch (err: any) {
    console.error('Unexpected registration delete error:', err);
    alert(`Delete failed: ${err?.message || err}`);
  }
};

  // Export meeting_registrations directly from Supabase as a CSV file
  const handleExportMeetingRegistrationsCSV = async () => {
    setExportingCsv(true);
    try {
      let rows: any[] = [];

      // 1. Fetch live entries directly from 'meeting_registrations' Supabase table
      if (supabase && isSupabaseConfigured) {
        try {
          const { data, error } = await supabase
            .from('meeting_registrations')
            .select('*')
            .order('created_at', { ascending: false });

          if (!error && data && data.length > 0) {
            rows = data;
          } else if (error) {
            console.warn('Notice querying meeting_registrations table:', error);
          }
        } catch (queryErr) {
          console.warn('Direct query to meeting_registrations failed, using fallback:', queryErr);
        }
      }

      // 2. Fallback to rawMeetingRegistrations in state
      if (rows.length === 0 && rawMeetingRegistrations && rawMeetingRegistrations.length > 0) {
        rows = rawMeetingRegistrations;
      }

      // 3. Fallback to registrations list if meeting_registrations is not populated
      if (rows.length === 0 && registrations && registrations.length > 0) {
        rows = registrations.map(r => ({
          id: r.id,
          first_name: r.firstName || r.userName?.split(' ')[0] || '',
          surname: r.surname || r.userName?.split(' ').slice(1).join(' ') || '',
          email: r.userEmail || r.email || '',
          phone_number: r.userPhone || r.phone || '',
          address: r.address || '',
          nearest_branch: r.userBranch || r.location || '',
          age: r.ageRange || '',
          gender: r.gender || '',
          expecations_prayer_request: r.expectations || '',
          how_you_heard: r.howHeard || '',
          meeting_date: r.eventDate || '',
          created_at: r.registrationDate || new Date().toISOString()
        }));
      }

      if (rows.length === 0) {
        alert('No registration records found in meeting_registrations to export.');
        setExportingCsv(false);
        return;
      }

      // Format CSV Columns according to meeting_registrations schema
      const headers = [
        'ID',
        'First Name',
        'Surname',
        'Email Address',
        'Phone Number',
        'Address',
        'Nearest Branch',
        'Age Range',
        'Gender',
        'Expectations / Prayer Request',
        'How You Heard',
        'Meeting Date',
        'Created At (Timestamp)'
      ];

      // Sanitizer for CSV escaping
      const escapeCsvCell = (value: any): string => {
        if (value === null || value === undefined) return '""';
        const str = String(value).replace(/"/g, '""');
        return `"${str}"`;
      };

      const csvDataRows = rows.map(r => [
        escapeCsvCell(r.id || ''),
        escapeCsvCell(r.first_name || r.firstName || ''),
        escapeCsvCell(r.surname || r.lastName || ''),
        escapeCsvCell(r.email || r.userEmail || ''),
        escapeCsvCell(r.phone_number || r.phone || r.userPhone || ''),
        escapeCsvCell(r.address || ''),
        escapeCsvCell(r.nearest_branch || r.userBranch || r.location || 'Lekki HQ'),
        escapeCsvCell(r.age || r.ageRange || ''),
        escapeCsvCell(r.gender || ''),
        escapeCsvCell(r.expecations_prayer_request || r.expectations || ''),
        escapeCsvCell(r.how_you_heard || r.howHeard || ''),
        escapeCsvCell(r.meeting_date || r.eventDate || ''),
        escapeCsvCell(r.created_at || r.registrationDate || '')
      ]);

      const csvString = [headers.join(','), ...csvDataRows.map(row => row.join(','))].join('\r\n');
      
      // Generate downloadable Blob with UTF-8 BOM for Excel compatibility
      const blob = new Blob(['\uFEFF' + csvString], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const downloadLink = document.createElement('a');
      const filename = `meeting_registrations_export_${new Date().toISOString().split('T')[0]}.csv`;
      
      downloadLink.setAttribute('href', url);
      downloadLink.setAttribute('download', filename);
      document.body.appendChild(downloadLink);
      downloadLink.click();
      document.body.removeChild(downloadLink);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      console.error('Failed to export meeting registrations to CSV:', err);
      alert('An error occurred while generating the CSV export.');
    } finally {
      setExportingCsv(false);
    }
  };

  // Export to Excel (.xlsx) using SheetJS
  const handleExportMeetingRegistrationsExcel = async () => {
    setExportingExcel(true);
    try {
      let rows: any[] = [];
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase
          .from('meeting_registrations')
          .select('*')
          .order('created_at', { ascending: false });

        if (!error && data && data.length > 0) {
          rows = data;
        } else {
          rows = rawMeetingRegistrations.length > 0 ? rawMeetingRegistrations : registrations;
        }
      } else {
        rows = rawMeetingRegistrations.length > 0 ? rawMeetingRegistrations : registrations;
      }

      if (rows.length === 0) {
        alert('No registration records found to export.');
        setExportingExcel(false);
        return;
      }

      // Format Sheet 1: Master Registrations List
      const formattedMasterRows = rows.map((r, idx) => {
        const regId = r.id || `GEC-REG-${1000 + idx}`;
        const currentStatus = regStatusMap[regId] || r.status || 'Confirmed';
        return {
          'S/N': idx + 1,
          'Registration Code': regId,
          'First Name': r.first_name || r.firstName || '',
          'Surname': r.surname || r.lastName || '',
          'Full Name': `${r.surname || r.lastName || ''} ${r.first_name || r.firstName || ''}`.trim() || 'GEC Attendee',
          'Email Address': r.email || r.userEmail || '',
          'Phone Number': r.phone_number || r.phone || r.userPhone || 'N/A',
          'Nearest Branch': r.nearest_branch || r.userBranch || r.location || 'Lekki HQ',
          'Attendance Mode': r.mode || r.attendance_mode || 'Physical Attendance',
          'Residential Address': r.address || 'N/A',
          'Age Range': r.age || r.ageRange || '26-35',
          'Gender': r.gender || 'Not specified',
          'Denomination / Church': r.denomination || "God's Edifice Church",
          'Expectations / Prayer Request': r.expecations_prayer_request || r.expectations || 'Spiritual growth and alignment',
          'How You Heard': r.how_you_heard || r.howHeard || 'Church Announcement',
          'Meeting / Event Title': r.event_name || r.eventName || 'Edifice Conference 2026',
          'Meeting Date': r.meeting_date || r.eventDate || 'November 12-15, 2026',
          'Registration Date': r.created_at ? new Date(r.created_at).toLocaleString() : new Date().toLocaleString(),
          'Check-in Status': currentStatus
        };
      });

      // Create Workbook
      const wb = XLSX.utils.book_new();

      // Sheet 1: All Registrations Master Board
      const wsMaster = XLSX.utils.json_to_sheet(formattedMasterRows);
      
      // Auto-fit column widths
      const colWidths = Object.keys(formattedMasterRows[0] || {}).map(key => ({
        wch: Math.max(key.length + 4, ...formattedMasterRows.map(r => String((r as any)[key] || '').length + 2))
      }));
      wsMaster['!cols'] = colWidths;

      XLSX.utils.book_append_sheet(wb, wsMaster, 'All Registrations');

      // Sheet 2: Summary by Branch
      const branchCounts: { [branch: string]: { total: number; physical: number; virtual: number } } = {};
      formattedMasterRows.forEach(r => {
        const br = r['Nearest Branch'] || 'Lekki HQ';
        if (!branchCounts[br]) {
          branchCounts[br] = { total: 0, physical: 0, virtual: 0 };
        }
        branchCounts[br].total += 1;
        if (String(r['Attendance Mode']).toLowerCase().includes('virt')) {
          branchCounts[br].virtual += 1;
        } else {
          branchCounts[br].physical += 1;
        }
      });
      const branchSummaryData = Object.entries(branchCounts).map(([branch, stats]) => ({
        'Branch Location': branch,
        'Total Attendees': stats.total,
        'Physical Mode': stats.physical,
        'Virtual Mode': stats.virtual,
        'Share of Total': `${((stats.total / formattedMasterRows.length) * 100).toFixed(1)}%`
      }));
      const wsBranch = XLSX.utils.json_to_sheet(branchSummaryData);
      wsBranch['!cols'] = [{ wch: 25 }, { wch: 18 }, { wch: 16 }, { wch: 16 }, { wch: 15 }];
      XLSX.utils.book_append_sheet(wb, wsBranch, 'Branch Breakdown');

      // Sheet 3: Summary by Event
      const eventCounts: { [ev: string]: number } = {};
      formattedMasterRows.forEach(r => {
        const ev = r['Meeting / Event Title'] || 'Edifice Conference';
        eventCounts[ev] = (eventCounts[ev] || 0) + 1;
      });
      const eventSummaryData = Object.entries(eventCounts).map(([ev, count]) => ({
        'Event / Meeting Title': ev,
        'Total Registrations': count,
        'Percentage': `${((count / formattedMasterRows.length) * 100).toFixed(1)}%`
      }));
      const wsEvent = XLSX.utils.json_to_sheet(eventSummaryData);
      wsEvent['!cols'] = [{ wch: 35 }, { wch: 22 }, { wch: 15 }];
      XLSX.utils.book_append_sheet(wb, wsEvent, 'Event Breakdown');

      // Generate and trigger download
      const filename = `GEC_Event_Registrations_${new Date().toISOString().split('T')[0]}.xlsx`;
      XLSX.writeFile(wb, filename);
    } catch (err: any) {
      console.error('Failed to export to Excel:', err);
      alert('An error occurred while generating the Excel spreadsheet.');
    } finally {
      setExportingExcel(false);
    }
  };

  // Status map updater
  const handleUpdateRegStatus = (regId: string, status: string) => {
    const updated = { ...regStatusMap, [regId]: status };
    setRegStatusMap(updated);
    localStorage.setItem('gec_reg_status_map', JSON.stringify(updated));
  };

  // Toggle Audio Playback
  const toggleAudioPlayback = (audioUrl: string) => {
    if (!audioPreviewRef.current) {
      audioPreviewRef.current = new Audio();
    }
    
    if (playingAudioUrl === audioUrl) {
      audioPreviewRef.current.pause();
      setPlayingAudioUrl(null);
    } else {
      audioPreviewRef.current.src = audioUrl;
      audioPreviewRef.current.play().catch(e => console.warn('Playback error:', e));
      setPlayingAudioUrl(audioUrl);
      audioPreviewRef.current.onended = () => setPlayingAudioUrl(null);
    }
  };

  // Publication Handlers
  const handleAddPublication = async (e: React.FormEvent) => {
    e.preventDefault();
    setPubError(null);
    setPubSuccess(null);

    if (!pubTitle.trim()) {
      setPubError('Publication title is required.');
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      setPubError('Supabase is not configured. Please check your Supabase credentials.');
      return;
    }

    // Refresh and ensure active Supabase Auth session
    let authUser = session?.user;
    if (!authUser && supabase?.auth) {
      try {
        const { data: { session: activeSession } } = await supabase.auth.getSession();
        if (activeSession?.user) {
          authUser = activeSession.user;
          setSession(activeSession);
        }
      } catch (sessErr) {
        console.warn('Could not retrieve active session:', sessErr);
      }
    }

    setUploadingPub(true);
    setPubUploadProgress(15);

    let finalFileUrl = pubFileUrl.trim();
    let finalCoverUrl = pubCoverUrl.trim();

    try {
      // 1. Upload PDF document to Publications bucket under pubs/
      if (pubFile) {
        setPubUploadProgress(35);
        const fileExt = pubFile.name.split('.').pop() || 'pdf';
        const fileName = `pubs/${Date.now()}-${Math.random().toString(36).substring(2, 9)}.${fileExt}`;

        const { error: uploadError } = await supabase.storage
          .from('Publications')
          .upload(fileName, pubFile, { cacheControl: '3600', upsert: false });

        if (uploadError) {
          throw new Error(`PDF upload failed: ${uploadError.message}`);
        }

        const { data: { publicUrl } } = supabase.storage.from('Publications').getPublicUrl(fileName);
        finalFileUrl = publicUrl;
        setPubUploadProgress(60);
      }

      // 2. Upload cover image to Publications bucket under covers/
      if (pubCoverFile) {
        setPubUploadProgress(70);
        const fileExt = pubCoverFile.name.split('.').pop() || 'jpg';
        const fileName = `covers/${Date.now()}-${Math.random().toString(36).substring(2, 9)}.${fileExt}`;

        const { error: coverUploadError } = await supabase.storage
          .from('Publications')
          .upload(fileName, pubCoverFile, {
            cacheControl: '3600',
            upsert: false
          });

        if (coverUploadError) {
          throw new Error(`Cover image upload failed: ${coverUploadError.message}`);
        }

        const { data: coverData } = supabase.storage
          .from('Publications')
          .getPublicUrl(fileName);

        finalCoverUrl = coverData.publicUrl;
      }

      if (!finalCoverUrl) {
        finalCoverUrl = 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?q=80&w=800&auto=format&fit=crop';
      }

      setPubUploadProgress(85);

      const newPublicationId = `pub-${Date.now()}`;
      const pubYearNum = Number(pubYear) || new Date().getFullYear();

      // 3. Insert publication into Supabase `publications` table
      const { error: dbError } = await supabase
        .from('publications')
        .insert([
          {
            id: newPublicationId,
            title: pubTitle.trim(),
            type: pubType || 'bulletin',
            author: pubAuthor.trim() || 'Pastor Abiodun Adebayo',
            description: pubDescription.trim() || "Monthly bulletin available for download to get edified and equipped with God's word.",
            cover_url: finalCoverUrl,
            month: pubMonth,
            publish_year: pubYearNum,
            file_url: finalFileUrl
          }
        ]);

      if (dbError) {
        const isRls = dbError.code === '42501' || dbError.message?.toLowerCase().includes('row-level security');
        if (isRls) {
          setPubError('RLS_POLICY_ERROR');
        } else {
          setPubError(`Failed to save publication: ${dbError.message}`);
        }
        setUploadingPub(false);
        setPubUploadProgress(0);
        return;
      }

      // Refresh list from database & sync across tabs
      await fetchCloudPublications();
      window.dispatchEvent(new Event('gec_publications_updated'));

      // Reset Form
      setPubTitle('');
      setPubAuthor('Pastor Abiodun Adebayo');
      setPubType('bulletin');
      setPubDescription('');
      setPubCoverUrl('');
      setPubCoverFile(null);
      setPubYear(new Date().getFullYear());
      setPubFileUrl('');
      setPubFile(null);
      if (pubFileInputRef.current) {
        pubFileInputRef.current.value = '';
      }
      if (pubCoverInputRef.current) {
        pubCoverInputRef.current.value = '';
      }
      setUploadingPub(false);
      setPubUploadProgress(100);
      setPubSuccess('Monthly bulletin published successfully! It is now live in the GEC Publications catalog.');
      setTimeout(() => setPubUploadProgress(0), 1000);
    } catch (err: any) {
      setPubError(err?.message || 'Publication upload failed.');
      setUploadingPub(false);
      setPubUploadProgress(0);
    }
  };

  const handleDeletePublication = async (id: string) => {
    if (!confirm('Are you sure you want to permanently delete this publication and its PDF file?')) {
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      alert('Supabase is not configured.');
      return;
    }

    const publication = publicationsList.find(p => p.id === id);
    if (!publication) {
      alert('Publication not found.');
      return;
    }

    setDeletingPubId(id);

    try {
      // 1. Delete PDF from Storage
      if (publication.fileUrl) {
        await safeDeleteStorageFile(publication.fileUrl, 'Publications');
        if (publication.fileUrl.includes('/bulletin-publications/')) {
          await safeDeleteStorageFile(publication.fileUrl, 'bulletin-publications');
        }
        if (publication.fileUrl.includes('/publications/')) {
          await safeDeleteStorageFile(publication.fileUrl, 'publications');
        }
      }

      // 2. Delete Cover Image from Storage if stored in Supabase
      if (publication.coverUrl && (publication.coverUrl.includes('/storage/v1/object/public/') || publication.coverUrl.includes('/Publications/'))) {
        await safeDeleteStorageFile(publication.coverUrl, 'Publications');
      }

      // 3. Delete row from Supabase `publications` table
      const { error: dbErr } = await supabase
        .from('publications')
        .delete()
        .eq('id', id);

      if (dbErr) {
        throw new Error(dbErr.message || 'Failed to delete publication from database.');
      }

      // 4. Update UI State only after database deletion succeeds
      setPublicationsList(prev => prev.filter(p => p.id !== id));

      // Clean local cache
      try {
        const saved = localStorage.getItem('gec_user_library');
        if (saved) {
          const parsed = JSON.parse(saved);
          localStorage.setItem('gec_user_library', JSON.stringify(parsed.filter((p: any) => p.id !== id)));
        }
      } catch {}

      window.dispatchEvent(new Event('gec_publications_updated'));
      alert('Publication and PDF file deleted successfully.');

    } catch (err: any) {
      console.error('Failed to delete publication:', err);
      alert(`Failed to delete publication: ${err?.message || 'Please try again'}`);
    } finally {
      setDeletingPubId(null);
    }
  };

  const handleDeleteAllPublications = async () => {
    if (!confirm('Are you sure you want to delete and clear ALL publications from the catalog? This cannot be undone.')) {
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      alert('Supabase is not configured.');
      return;
    }

    try {
      // Remove all storage files
      for (const pub of publicationsList) {
        if (pub.fileUrl) {
          await safeDeleteStorageFile(pub.fileUrl, 'Publications');
        }
        if (pub.coverUrl) {
          await safeDeleteStorageFile(pub.coverUrl, 'Publications');
        }
      }

      // Delete all records from `publications` database table
      const { error: dbErr } = await supabase
        .from('publications')
        .delete()
        .neq('id', '00000000-0000-0000-0000-000000000000');

      if (dbErr) {
        throw new Error(dbErr.message || 'Failed to clear publications from database.');
      }

      setPublicationsList([]);
      try {
        localStorage.removeItem('gec_user_library');
      } catch {}

      window.dispatchEvent(new Event('gec_publications_updated'));
      alert('All publications cleared successfully.');

    } catch (err: any) {
      console.error('Failed to clear publications:', err);
      alert(`Failed to clear publications: ${err?.message || err}`);
    }
  };

// =========================================================
// SONG HANDLERS — Songs table + Songs storage only (Single Source of Truth)
// =========================================================

// Add Song Handler
const handleAddSong = async (e: React.FormEvent) => {
  e.preventDefault();
  setSongError(null);
  setSongSuccess(null);

  if (!songTitle.trim()) {
    setSongError('Song title is required.');
    return;
  }

  if (!songFile && !songAudioUrl.trim()) {
    setSongError('Please select an audio file or provide an audio URL.');
    return;
  }

  if (!isSupabaseConfigured || !supabase) {
    setSongError('Supabase is not configured.');
    return;
  }

  // Refresh active Supabase Auth session
  if (supabase?.auth) {
    try {
      const { data: { session: activeSession }, error: sessionError } =
        await supabase.auth.refreshSession();

      if (sessionError) {
        setSongError(sessionError.message || 'Authentication session refresh error.');
        return;
      }

      if (!activeSession?.user) {
        setSongError('You must be signed in to upload a song.');
        return;
      }

      setSession(activeSession);
    } catch (sessErr: any) {
      setSongError(sessErr?.message || 'Authentication error while refreshing session.');
      return;
    }
  }

  setUploadingSong(true);
  setSongUploadProgress(15);

  let finalAudioUrl = songAudioUrl.trim();
  let lyricsPdfUrl = '';
  let detectedDuration = '4:30';
  let uploadedFilePath: string | null = null;
  let uploadedLyricsPdfPath: string | null = null;

  try {
    // 1. Detect audio duration
    if (songFile) {
      try {
        const objectUrl = URL.createObjectURL(songFile);
        const tempAudio = new Audio(objectUrl);

        await new Promise<void>((resolve) => {
          let resolved = false;

          const finish = () => {
            if (resolved) return;
            resolved = true;
            URL.revokeObjectURL(objectUrl);
            resolve();
          };

          tempAudio.onloadedmetadata = () => {
            if (tempAudio.duration && !isNaN(tempAudio.duration)) {
              const mins = Math.floor(tempAudio.duration / 60);
              const secs = Math.floor(tempAudio.duration % 60);
              detectedDuration = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
            }
            finish();
          };

          tempAudio.onerror = finish;
          setTimeout(finish, 2000);
        });
      } catch (durationError) {
        console.warn('Could not read audio duration:', durationError);
      }

      // 2. Upload audio to SONGS bucket
      setSongUploadProgress(35);

      const fileExt = songFile.name.split('.').pop()?.toLowerCase() || 'mp3';
      const safeFileName = songFile.name
        .replace(/\.[^/.]+$/, '')
        .replace(/[^a-zA-Z0-9-_]/g, '-')
        .toLowerCase();

      const fileName = `song-${Date.now()}-${safeFileName}.${fileExt}`;
      uploadedFilePath = `songs/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('Songs')
        .upload(uploadedFilePath, songFile, {
          cacheControl: '3600',
          upsert: false,
          contentType: songFile.type || 'audio/mpeg'
        });

      if (uploadError) {
        throw new Error(`Song audio upload failed: ${uploadError.message}`);
      }

      // 3. Get audio public URL
      const {
        data: { publicUrl }
      } = supabase.storage
        .from('Songs')
        .getPublicUrl(uploadedFilePath);

      if (!publicUrl) {
        throw new Error('Could not generate a public URL for the uploaded song.');
      }

      finalAudioUrl = publicUrl;
    }

    // 4. Upload lyrics PDF if provided
    if (songLyricsFile) {
      setSongUploadProgress(50);

      const lyricsSafeName = songLyricsFile.name
        .replace(/\.[^/.]+$/, '')
        .replace(/[^a-zA-Z0-9-_]/g, '-')
        .toLowerCase();

      const lyricsFileName = `lyrics-${Date.now()}-${lyricsSafeName}.pdf`;
      uploadedLyricsPdfPath = `lyrics/${lyricsFileName}`;

      const { error: lyricsUploadError } = await supabase.storage
        .from('Songs')
        .upload(uploadedLyricsPdfPath, songLyricsFile, {
          cacheControl: '3600',
          upsert: false,
          contentType: 'application/pdf'
        });

      if (lyricsUploadError) {
        throw new Error(`Lyrics PDF upload failed: ${lyricsUploadError.message}`);
      }

      const {
        data: { publicUrl: lyricsPublicUrl }
      } = supabase.storage
        .from('Songs')
        .getPublicUrl(uploadedLyricsPdfPath);

      if (!lyricsPublicUrl) {
        throw new Error('Could not generate a public URL for the lyrics PDF.');
      }

      lyricsPdfUrl = lyricsPublicUrl;
    }

    setSongUploadProgress(65);

    if (!finalAudioUrl) {
      throw new Error('No valid audio URL was obtained.');
    }

    // 5. INSERT INTO SONGS TABLE
    setSongUploadProgress(80);

    const { data: insertedSong, error: dbErr } = await supabase
      .from('Songs')
      .insert([
        {
          title: songTitle.trim(),
          artist: songArtist.trim() || 'Crossworship',
          album: songAlbum.trim() || 'Edifice Anthem Single',
          duration: detectedDuration,
          description: '',
          artwork:
            songCoverUrl.trim() ||
            'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?q=80&w=400&auto=format&fit=crop',
          audio_url: finalAudioUrl,
          lyrics_pdf_url: lyricsPdfUrl || null,
          downloads: 0
        }
      ])
      .select()
      .single();

    if (dbErr) {
      // Clean up uploaded files if DB insertion fails
      const filesToRemove: string[] = [];

      if (uploadedFilePath) {
        filesToRemove.push(uploadedFilePath);
      }

      if (uploadedLyricsPdfPath) {
        filesToRemove.push(uploadedLyricsPdfPath);
      }

      if (filesToRemove.length > 0) {
        try {
          await supabase.storage
            .from('Songs')
            .remove(filesToRemove);
        } catch (cleanupErr) {
          console.warn('Could not clean up uploaded song files:', cleanupErr);
        }
      }

      const isRls =
        dbErr.code === '42501' ||
        dbErr.message?.toLowerCase().includes('row-level security');

      if (isRls) {
        setSongError('RLS_POLICY_ERROR');
      } else {
        setSongError(`Song database insert failed: ${dbErr.message}`);
      }

      setUploadingSong(false);
      setSongUploadProgress(0);
      return;
    }

    // 6. Clean up stale localStorage
    try {
      localStorage.removeItem('gec_user_uploaded_songs');
      localStorage.removeItem('gec_songs_catalog');
    } catch (e) {
      // Ignore
    }

    // 7. Refresh catalog from Supabase
    await fetchCloudSongs();

    window.dispatchEvent(new Event('gec_songs_updated'));

    // 8. Reset form
    setSongTitle('');
    setSongArtist('');
    setSongAlbum('');
    setSongCoverUrl('');
    setSongLyricsFile(null);
    setSongAudioUrl('');
    setSongFile(null);

    if (songFileInputRef.current) {
      songFileInputRef.current.value = '';
    }

    setUploadingSong(false);
    setSongUploadProgress(100);
    setSongSuccess(
      `Song "${insertedSong?.title || songTitle}" uploaded and saved successfully!`
    );

    setTimeout(() => {
      setSongUploadProgress(0);
    }, 1000);

  } catch (err: any) {
    // Clean up uploaded files if anything fails
    const filesToRemove: string[] = [];

    if (uploadedFilePath) {
      filesToRemove.push(uploadedFilePath);
    }

    if (uploadedLyricsPdfPath) {
      filesToRemove.push(uploadedLyricsPdfPath);
    }

    if (filesToRemove.length > 0) {
      try {
        await supabase.storage
          .from('Songs')
          .remove(filesToRemove);
      } catch (cleanupErr) {
        console.warn('Could not clean up uploaded files after failure:', cleanupErr);
      }
    }

    setSongError(err?.message || 'Song upload failed.');
    setUploadingSong(false);
    setSongUploadProgress(0);
  }
};

// =========================================================
// DELETE ONE SONG (Removes from Songs Storage + Songs Table)
// =========================================================
// =========================================================
// DELETE ONE SONG (Removes Audio + Lyrics PDF + Songs Table Record)
// =========================================================

const handleDeleteSong = async (id: string) => {
  if (!confirm('Are you sure you want to permanently delete this song? This will remove the audio file, lyrics PDF, and database record.')) {
    return;
  }

  if (!isSupabaseConfigured || !supabase) {
    alert('Supabase is not configured.');
    return;
  }

  setDeletingSongId(id);

  try {
    // 1. Get the song first to extract audio, lyrics, and artwork storage paths
    const { data: song, error: fetchError } = await supabase
      .from('Songs')
      .select('id, title, audio_url, lyrics_pdf_url, artwork')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) {
      console.warn('Warning fetching song record before delete:', fetchError);
    }

    const currentSong = song || songsList.find(s => s.id === id);
    const audioUrl = currentSong?.audio_url || currentSong?.audioUrl;
    const lyricsPdfUrl = currentSong?.lyrics_pdf_url || currentSong?.lyricsPdfUrl;
    const artworkUrl = currentSong?.artwork || currentSong?.coverUrl;

    // 2. Delete audio file from Songs storage bucket
    if (audioUrl) {
      await safeDeleteStorageFile(audioUrl, 'Songs');
      if (audioUrl.includes('/songs/')) {
        await safeDeleteStorageFile(audioUrl, 'songs');
      }
    }

    // 3. Delete lyrics PDF from Songs storage bucket
    if (lyricsPdfUrl) {
      await safeDeleteStorageFile(lyricsPdfUrl, 'Songs');
      if (lyricsPdfUrl.includes('/songs/')) {
        await safeDeleteStorageFile(lyricsPdfUrl, 'songs');
      }
    }

    // 4. Delete artwork if hosted in Supabase storage
    if (artworkUrl && (artworkUrl.includes('/storage/v1/object/public/') || artworkUrl.includes('/Songs/'))) {
      await safeDeleteStorageFile(artworkUrl, 'Songs');
    }

    // 5. Delete database row from Songs table
    const { error: deleteError } = await supabase
      .from('Songs')
      .delete()
      .eq('id', id);

    if (deleteError) {
      throw new Error(deleteError.message || 'Failed to delete song from database.');
    }

    // 6. Update UI state only on success
    setSongsList(prev => prev.filter(s => s.id !== id));

    // 7. Remove stale localStorage
    try {
      localStorage.removeItem('gec_user_uploaded_songs');
      localStorage.removeItem('gec_songs_catalog');
      const savedDownloads = localStorage.getItem('gec_user_song_downloads');
      if (savedDownloads) {
        const parsed = JSON.parse(savedDownloads);
        localStorage.setItem('gec_user_song_downloads', JSON.stringify(parsed.filter((s: any) => s.id !== id)));
      }
    } catch (e) {}

    // 8. Refresh from Supabase
    await fetchCloudSongs();
    window.dispatchEvent(new Event('gec_songs_updated'));

    alert('Song, audio file, and lyrics PDF deleted successfully.');

  } catch (err: any) {
    console.error('Error deleting song:', err);
    alert(`Failed to delete song: ${err?.message || err}`);
  } finally {
    setDeletingSongId(null);
  }
};

// =========================================================
// DELETE ALL SONGS (Removes all files from Songs Bucket + Songs Table)
// =========================================================

const handleDeleteAllSongs = async () => {
  if (!confirm('Are you sure you want to delete ALL songs? This will permanently remove every song and audio file from the Songs storage and database table.')) {
    return;
  }

  if (!isSupabaseConfigured || !supabase) {
    alert('Supabase is not configured.');
    return;
  }

  try {
    // 1. Fetch all existing songs to identify storage files
    const { data: allSongs, error: fetchError } = await supabase
      .from('Songs')
      .select('id, audio_url, lyrics_pdf_url, artwork');

    if (fetchError) {
      console.error('Failed to fetch songs for deletion:', fetchError);
      alert(`Failed to fetch songs list: ${fetchError.message}`);
      return;
    }

    if (allSongs && allSongs.length > 0) {
      // 2. Remove all audio and lyrics files from storage
      for (const s of allSongs) {
        if (s.audio_url) await safeDeleteStorageFile(s.audio_url, 'Songs');
        if (s.lyrics_pdf_url) await safeDeleteStorageFile(s.lyrics_pdf_url, 'Songs');
        if (s.artwork) await safeDeleteStorageFile(s.artwork, 'Songs');
      }

      // 3. Delete all rows from Songs database table
      const ids = allSongs.map(s => s.id);
      const { error: dbDeleteError } = await supabase
        .from('Songs')
        .delete()
        .in('id', ids);

      if (dbDeleteError) {
        throw new Error(dbDeleteError.message || 'Failed to delete songs from database.');
      }
    }

    // 4. Clear state & stale storage
    setSongsList([]);
    try {
      localStorage.removeItem('gec_user_uploaded_songs');
      localStorage.removeItem('gec_songs_catalog');
      localStorage.removeItem('gec_user_song_downloads');
    } catch (e) {}

    // 5. Refresh from Supabase
    await fetchCloudSongs();
    window.dispatchEvent(new Event('gec_songs_updated'));

    alert('All songs deleted successfully.');

  } catch (err: any) {
    console.error('Error deleting songs:', err);
    alert(`Failed to delete songs: ${err?.message || err}`);
  }
};


// =========================================================
// RESET SONGS (Wipes Songs database + Storage)
// =========================================================

const handleResetDefaultSongs = async () => {
  await handleDeleteAllSongs();
};

// =========================================================
// BRANCH IMAGE MANAGEMENT & SUPABASE UPLOAD HANDLERS
// =========================================================

const handleBranchFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
  setBranchImageError(null);
  setBranchImageSuccess(null);
  const file = e.target.files?.[0];
  if (!file) return;

  // Validation: Accept JPG/JPEG, PNG, WebP
  const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
  if (!validTypes.includes(file.type.toLowerCase())) {
    setBranchImageError('Unsupported file format. Please choose a JPG, PNG, or WebP image.');
    if (branchFileInputRef.current) branchFileInputRef.current.value = '';
    setBranchImageFile(null);
    setBranchImagePreview(null);
    return;
  }

  // Validation: Max 5 MB
  const maxSizeBytes = 5 * 1024 * 1024;
  if (file.size > maxSizeBytes) {
    setBranchImageError('File is too large. Branch images must be smaller than 5 MB.');
    if (branchFileInputRef.current) branchFileInputRef.current.value = '';
    setBranchImageFile(null);
    setBranchImagePreview(null);
    return;
  }

  setBranchImageFile(file);
  const previewUrl = URL.createObjectURL(file);
  setBranchImagePreview(previewUrl);
};

const handleUploadBranchImage = async (e: React.FormEvent) => {
  e.preventDefault();
  if (!selectedBranchId) {
    setBranchImageError('Please select a branch from the list.');
    return;
  }
  if (!branchImageFile) {
    setBranchImageError('Please select a photo file to upload.');
    return;
  }

  setBranchImageError(null);
  setBranchImageSuccess(null);

  if (!isSupabaseConfigured || !supabase) {
    setBranchImageError('Supabase is not configured. Please check your Supabase environment variables.');
    return;
  }

  try {
    setUploadingBranchImage(true);
    setBranchUploadProgress(10);

    // 1. Session Refresh & Admin Verification
    const { data: { session: activeSession }, error: sessionErr } = await supabase.auth.refreshSession();
    if (sessionErr) {
      setBranchImageError(sessionErr.message || 'Authentication session refresh failed.');
      setUploadingBranchImage(false);
      setBranchUploadProgress(0);
      return;
    }
    if (!activeSession?.user) {
      setBranchImageError('No authenticated session found. Please log in again.');
      setUploadingBranchImage(false);
      setBranchUploadProgress(0);
      return;
    }
    setSession(activeSession);

    const isAdmin = await checkIfAdmin(activeSession.user.id);
    const isDev = activeSession.user.email?.toLowerCase() === 'boluakintola@gmail.com';
    if (!isAdmin && !isDev) {
      setBranchImageError('Unauthorized: You must have an Administrator role to manage branch images.');
      setUploadingBranchImage(false);
      setBranchUploadProgress(0);
      return;
    }

    // 2. Prepare Storage Path in bucket 'branch-images'
    const currentBranch = branchesList.find(b => b.id === selectedBranchId) || ministryBranches.find(b => b.id === selectedBranchId);
    const previousImageUrl = currentBranch?.imageUrl || currentBranch?.pastorPhoto || '';
    
    const cleanFileName = branchImageFile.name.replace(/[^a-zA-Z0-9.-]/g, '_');
    const storagePath = `branches/${selectedBranchId}/${Date.now()}_${cleanFileName}`;

    setBranchUploadProgress(35);

    // 3. Upload to Supabase Storage 'branch-images' bucket
    const { error: uploadError } = await supabase.storage
      .from('branch-images')
      .upload(storagePath, branchImageFile, {
        cacheControl: '3600',
        upsert: false,
        contentType: branchImageFile.type || 'image/jpeg'
      });

    if (uploadError) {
      const isRls = uploadError.message?.toLowerCase().includes('row-level security') || (uploadError as any).statusCode === '403';
      if (isRls) {
        setBranchImageError('RLS_STORAGE_ERROR');
      } else {
        setBranchImageError(`Storage upload failed: ${uploadError.message}`);
      }
      setUploadingBranchImage(false);
      setBranchUploadProgress(0);
      return;
    }

    setBranchUploadProgress(65);

    // 4. Retrieve Public URL
    const { data: urlData } = supabase.storage
      .from('branch-images')
      .getPublicUrl(storagePath);

    const publicUrl = urlData?.publicUrl;
    if (!publicUrl) {
      setBranchImageError('Failed to generate public URL for uploaded branch image.');
      setUploadingBranchImage(false);
      setBranchUploadProgress(0);
      return;
    }

    setBranchUploadProgress(80);

    // 5. Persist to public.branches table in Supabase
    const { error: dbError } = await supabase
      .from('branches')
      .upsert({
        id: selectedBranchId,
        name: currentBranch?.name || selectedBranchId,
        pastor_photo: publicUrl,
        image_url: publicUrl,
        updated_at: new Date().toISOString()
      }, { onConflict: 'id' });

    if (dbError) {
      // Clean up the newly uploaded file if database insertion fails
      try {
        await supabase.storage.from('branch-images').remove([storagePath]);
      } catch (cleanupErr) {
        console.warn('Could not clean up uploaded branch image after db failure:', cleanupErr);
      }

      const isRls = dbError.code === '42501' || dbError.message?.toLowerCase().includes('row-level security');
      if (isRls) {
        setBranchImageError('RLS_DB_ERROR');
      } else {
        setBranchImageError(`Database update failed: ${dbError.message}`);
      }
      setUploadingBranchImage(false);
      setBranchUploadProgress(0);
      return;
    }

    // 6. Safe cleanup of old custom image from storage if applicable
    if (
      previousImageUrl && 
      previousImageUrl !== publicUrl && 
      previousImageUrl.includes('/branch-images/branches/' + selectedBranchId + '/')
    ) {
      try {
        const oldPath = previousImageUrl.split('/branch-images/')[1]?.split('?')[0];
        if (oldPath) {
          await supabase.storage.from('branch-images').remove([oldPath]);
        }
      } catch (oldCleanupErr) {
        console.warn('Could not remove previous branch image from storage:', oldCleanupErr);
      }
    }

    // 7. Update local state and localStorage cache
    try {
      const saved = localStorage.getItem('gec_branch_image_overrides');
      const map = saved ? JSON.parse(saved) : {};
      map[selectedBranchId] = publicUrl;
      localStorage.setItem('gec_branch_image_overrides', JSON.stringify(map));
    } catch {}

    setBranchesList(prev => prev.map(b => b.id === selectedBranchId ? {
      ...b,
      imageUrl: publicUrl,
      pastorPhoto: publicUrl
    } : b));

    setBranchImageFile(null);
    setBranchImagePreview(null);
    if (branchFileInputRef.current) branchFileInputRef.current.value = '';

    setUploadingBranchImage(false);
    setBranchUploadProgress(100);
    setBranchImageSuccess(`Successfully uploaded and updated photo for ${currentBranch?.name || 'the branch'}!`);

    window.dispatchEvent(new Event('gec_branches_updated'));

    setTimeout(() => {
      setBranchUploadProgress(0);
    }, 1500);

  } catch (err: any) {
    console.error('Error during branch image upload:', err);
    setBranchImageError(err?.message || 'An unexpected error occurred during branch image upload.');
    setUploadingBranchImage(false);
    setBranchUploadProgress(0);
  }
};

const handleResetBranchToDefault = async (branchId: string) => {
  const defaultBranch = ministryBranches.find(b => b.id === branchId);
  if (!defaultBranch) return;

  if (!confirm(`Are you sure you want to reset the photo for ${defaultBranch.name} to default? This will permanently delete the custom uploaded photo from storage.`)) {
    return;
  }

  const currentBranch = branchesList.find(b => b.id === branchId);
  const currentImageUrl = currentBranch?.imageUrl || currentBranch?.pastorPhoto || '';

  setBranchImageError(null);
  setBranchImageSuccess(null);
  setDeletingBranchId(branchId);

  try {
    if (supabase && isSupabaseConfigured) {
      // Upsert default pastor photo into database
      await supabase
        .from('branches')
        .upsert({
          id: branchId,
          name: defaultBranch.name,
          pastor_photo: defaultBranch.pastorPhoto,
          image_url: defaultBranch.pastorPhoto,
          updated_at: new Date().toISOString()
        }, { onConflict: 'id' });

      // Clean up custom image from storage if applicable
      if (currentImageUrl) {
        await safeDeleteStorageFile(currentImageUrl, 'branch-images');
      }
    }

    try {
      const saved = localStorage.getItem('gec_branch_image_overrides');
      const map = saved ? JSON.parse(saved) : {};
      delete map[branchId];
      localStorage.setItem('gec_branch_image_overrides', JSON.stringify(map));
    } catch {}

    setBranchesList(prev => prev.map(b => b.id === branchId ? {
      ...b,
      imageUrl: defaultBranch.pastorPhoto,
      pastorPhoto: defaultBranch.pastorPhoto
    } : b));

    setBranchImageSuccess(`Reset image for ${defaultBranch.name} to default photo.`);
    window.dispatchEvent(new Event('gec_branches_updated'));
    alert(`Photo for ${defaultBranch.name} reset to default successfully.`);
  } catch (err: any) {
    setBranchImageError(`Failed to reset branch photo: ${err?.message || err}`);
    alert(`Failed to reset branch photo: ${err?.message || err}`);
  } finally {
    setDeletingBranchId(null);
  }
};

  // Add Gallery Handler
  const handleAddGallery = (e: React.FormEvent) => {
    e.preventDefault();
    if (!galleryTitle || !galleryImageUrl) {
      alert('Title and Image URL are required.');
      return;
    }
    const newItem: GalleryItem = {
      id: `gallery-${Date.now()}`,
      title: galleryTitle.trim(),
      description: galleryDesc.trim() || 'God’s Edifice Church dynamic moment.',
      category: galleryCategory,
      imageUrl: galleryImageUrl.trim(),
      date: new Date().toISOString().split('T')[0]
    };

    const updated = [newItem, ...galleryList];
    setGalleryList(updated);
    localStorage.setItem('gec_user_uploaded_gallery', JSON.stringify(updated));
    window.dispatchEvent(new Event('gec_gallery_updated'));

    // Reset Form
    setGalleryTitle('');
    setGalleryDesc('');
    setGalleryCategory('Worship');
    setGalleryImageUrl('');
    alert('Gallery image uploaded successfully!');
  };

  // Delete Gallery Handler
  const handleDeleteGallery = async (id: string) => {
    if (!confirm('Are you sure you want to permanently delete this gallery image?')) return;

    setDeletingGalleryId(id);

    try {
      const item = galleryList.find(g => g.id === id);

      // 1. Delete image file from Supabase storage if it was uploaded to storage
      if (item?.imageUrl) {
        await safeDeleteStorageFile(item.imageUrl, 'branch-images');
        await safeDeleteStorageFile(item.imageUrl, 'Teachings');
      }

      // 2. Delete from Supabase gallery table if it exists
      if (supabase && isSupabaseConfigured) {
        try {
          await supabase.from('gallery').delete().eq('id', id);
        } catch (e) {
          // Table may not exist if only client-persisted
        }
      }

      // 3. Update local state and localStorage
      const updated = galleryList.filter(item => item.id !== id);
      setGalleryList(updated);
      localStorage.setItem('gec_user_uploaded_gallery', JSON.stringify(updated));
      window.dispatchEvent(new Event('gec_gallery_updated'));

      alert('Gallery image deleted successfully.');
    } catch (err: any) {
      console.error('Error deleting gallery item:', err);
      alert(`Failed to delete gallery item: ${err?.message || err}`);
    } finally {
      setDeletingGalleryId(null);
    }
  };

  // Add Event Handler
  const handleAddEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventTitleInput || !eventDateInput) {
      alert('Event title and date are required.');
      return;
    }
    const newEvent: ChurchEvent = {
      id: `event-${Date.now()}`,
      title: eventTitleInput.trim(),
      date: eventDateInput.trim(),
      time: eventTimeInput.trim() || '06:00 PM',
      location: eventLocationInput.trim() || 'GEC Lekki HQ',
      mode: eventModeInput,
      banner: eventBannerInput.trim() || 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?q=80&w=1200&auto=format&fit=crop',
      description: eventDescriptionInput.trim() || 'GEC centerpiece apostolic meeting.',
      speaker: eventSpeakerInput.trim() || 'Pastor Abiodun Adebayo',
      registeredCount: 0
    };

    const updated = [newEvent, ...eventsList];
    setEventsList(updated);
    localStorage.setItem('gec_upcoming_meetings', JSON.stringify(updated));
    window.dispatchEvent(new Event('gec_events_updated'));

    // Reset Form
    setEventTitleInput('');
    setEventDateInput('');
    setEventTimeInput('');
    setEventLocationInput('');
    setEventModeInput('physical');
    setEventBannerInput('');
    setEventDescriptionInput('');
    setEventSpeakerInput('');
    alert('Meeting created successfully!');
  };

  // Delete Event Handler
  const handleDeleteEvent = async (id: string) => {
    if (!confirm('Are you sure you want to permanently delete this church event?')) return;

    setDeletingEventId(id);

    try {
      const event = eventsList.find(e => e.id === id);

      // 1. Delete banner image from Supabase storage if applicable
      if (event?.banner) {
        await safeDeleteStorageFile(event.banner, 'branch-images');
        await safeDeleteStorageFile(event.banner, 'Teachings');
      }

      // 2. Delete from Supabase events table if it exists
      if (supabase && isSupabaseConfigured) {
        try {
          await supabase.from('events').delete().eq('id', id);
        } catch (e) {
          // Table may not exist if only client-persisted
        }
      }

      // 3. Update local state and localStorage
      const updated = eventsList.filter(ev => ev.id !== id);
      setEventsList(updated);
      localStorage.setItem('gec_upcoming_meetings', JSON.stringify(updated));
      window.dispatchEvent(new Event('gec_events_updated'));

      alert('Event deleted successfully.');
    } catch (err: any) {
      console.error('Error deleting event:', err);
      alert(`Failed to delete event: ${err?.message || err}`);
    } finally {
      setDeletingEventId(null);
    }
  };

  // Save Site Settings Handler
  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    localStorage.setItem('gec_setting_church_name', churchNameSetting.trim());
    localStorage.setItem('gec_setting_pastor', residentPastorSetting.trim());
    localStorage.setItem('gec_setting_pastor_photo', pastorPhotoSetting.trim());
    localStorage.setItem('gec_setting_email', contactEmailSetting.trim());
    localStorage.setItem('gec_setting_phone', contactPhoneSetting.trim());
    alert('Site settings saved successfully!');
  };

  // SQL Script text to render with secure, strict RLS & Storage policies
  const sqlSetupScript = `-- =========================================================================
-- GOD'S EDIFICE CHURCH - SECURE SUPABASE SQL SCHEMA & RLS SETUP
-- Run this script in the Supabase SQL Editor (https://supabase.com/dashboard/project/_/sql)
-- =========================================================================

-- 1. Create Subscribers Table
CREATE TABLE IF NOT EXISTS public.subscribers (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    subscribed_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Create Standard Registrations Table
CREATE TABLE IF NOT EXISTS public.registrations (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL,
    event_name TEXT NOT NULL,
    first_name TEXT NOT NULL,
    surname TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    location TEXT,
    address TEXT,
    status TEXT DEFAULT 'Registered'::text,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 3. Create Conference Meeting Registrations Table (Edifice Conference Source of Truth)
CREATE TABLE IF NOT EXISTS public.meeting_registrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    first_name TEXT NOT NULL,
    surname TEXT NOT NULL,
    email TEXT NOT NULL,
    phone_number TEXT,
    address TEXT,
    nearest_branch TEXT,
    age TEXT,
    expecations_prayer_request TEXT,
    gender TEXT,
    how_you_heard TEXT,
    meeting_date TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 4. Create Teachings & Songs Table (category = 'Song' for songs, 'Sermon' for teachings)
CREATE TABLE IF NOT EXISTS public.teachings (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    speaker TEXT NOT NULL,
    category TEXT DEFAULT 'Sermon'::text,
    duration TEXT,
    date DATE NOT NULL,
    audio_url TEXT NOT NULL,
    cover_url TEXT,
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 5. Create Profiles Table with User Roles
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID REFERENCES auth.users ON DELETE CASCADE PRIMARY KEY,
    email TEXT NOT NULL,
    role TEXT DEFAULT 'user'::text,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 6. Helper Function to Check Admin Role
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.profiles 
    WHERE id = auth.uid() 
      AND (role = 'admin' OR email = 'boluakintola@gmail.com')
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 7. Row Trigger: Default new signups to role = 'user' (admin assigned explicitly or for designated email)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, email, role)
  VALUES (
    new.id, 
    new.email, 
    CASE 
      WHEN new.email = 'boluakintola@gmail.com' THEN 'admin'
      ELSE 'user'
    END
  )
  ON CONFLICT (id) DO UPDATE 
  SET email = EXCLUDED.email,
      role = CASE 
        WHEN public.profiles.email = 'boluakintola@gmail.com' THEN 'admin'
        ELSE public.profiles.role 
      END;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Ensure primary administrator email has role = 'admin'
UPDATE public.profiles 
SET role = 'admin' 
WHERE email = 'boluakintola@gmail.com';

-- 8. Enable Row Level Security (RLS) on all tables
ALTER TABLE public.subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teachings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- =========================================================================
-- SECURE POLICIES
-- =========================================================================

-- Profiles Policies
DROP POLICY IF EXISTS "Public profiles are readable by authenticated users" ON public.profiles;
DROP POLICY IF EXISTS "Public profiles are readable by everyone" ON public.profiles;
DROP POLICY IF EXISTS "Profiles readable by authenticated users" ON public.profiles;
DROP POLICY IF EXISTS "Users can read own profile or admin reads all" ON public.profiles;
CREATE POLICY "Users can read own profile or admin reads all" 
ON public.profiles FOR SELECT TO authenticated 
USING (auth.uid() = id OR public.is_admin());

DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile" 
ON public.profiles FOR UPDATE TO authenticated 
USING (auth.uid() = id);

-- 1. meeting_registrations Policies:
-- Public/anon users may INSERT. Admin only may SELECT, UPDATE, DELETE.
DROP POLICY IF EXISTS "Allow public insert meeting_registrations" ON public.meeting_registrations;
CREATE POLICY "Allow public insert meeting_registrations" 
ON public.meeting_registrations FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public select meeting_registrations" ON public.meeting_registrations;
DROP POLICY IF EXISTS "Allow admin select meeting_registrations" ON public.meeting_registrations;
CREATE POLICY "Allow admin select meeting_registrations" 
ON public.meeting_registrations FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "Allow admin update meeting_registrations" ON public.meeting_registrations;
CREATE POLICY "Allow admin update meeting_registrations" 
ON public.meeting_registrations FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Allow public delete meeting_registrations" ON public.meeting_registrations;
DROP POLICY IF EXISTS "Allow admin delete meeting_registrations" ON public.meeting_registrations;
CREATE POLICY "Allow admin delete meeting_registrations" 
ON public.meeting_registrations FOR DELETE TO authenticated USING (public.is_admin());

-- 2. registrations Policies:
-- Public/anon users may INSERT. Admin only may SELECT, UPDATE, DELETE.
DROP POLICY IF EXISTS "Allow public insert registrations" ON public.registrations;
CREATE POLICY "Allow public insert registrations" 
ON public.registrations FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public select registrations" ON public.registrations;
DROP POLICY IF EXISTS "Allow admin select registrations" ON public.registrations;
CREATE POLICY "Allow admin select registrations" 
ON public.registrations FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "Allow admin update registrations" ON public.registrations;
CREATE POLICY "Allow admin update registrations" 
ON public.registrations FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Allow public delete registrations" ON public.registrations;
DROP POLICY IF EXISTS "Allow admin delete registrations" ON public.registrations;
CREATE POLICY "Allow admin delete registrations" 
ON public.registrations FOR DELETE TO authenticated USING (public.is_admin());

-- 3. subscribers Policies:
-- Public users may INSERT. Admin only may SELECT, DELETE.
DROP POLICY IF EXISTS "Allow public insert subscribers" ON public.subscribers;
CREATE POLICY "Allow public insert subscribers" 
ON public.subscribers FOR INSERT TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public select subscribers" ON public.subscribers;
DROP POLICY IF EXISTS "Allow admin select subscribers" ON public.subscribers;
CREATE POLICY "Allow admin select subscribers" 
ON public.subscribers FOR SELECT TO authenticated USING (public.is_admin());

DROP POLICY IF EXISTS "Allow public delete subscribers" ON public.subscribers;
DROP POLICY IF EXISTS "Allow admin delete subscribers" ON public.subscribers;
CREATE POLICY "Allow admin delete subscribers" 
ON public.subscribers FOR DELETE TO authenticated USING (public.is_admin());

-- 4. teachings Policies:
-- Public users may SELECT. Admin only may INSERT, UPDATE, DELETE.
DROP POLICY IF EXISTS "Allow public select teachings" ON public.teachings;
CREATE POLICY "Allow public select teachings" 
ON public.teachings FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Allow public insert teachings" ON public.teachings;
DROP POLICY IF EXISTS "Allow admin insert teachings" ON public.teachings;
CREATE POLICY "Allow admin insert teachings" 
ON public.teachings FOR INSERT TO authenticated WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Allow admin update teachings" ON public.teachings;
CREATE POLICY "Allow admin update teachings" 
ON public.teachings FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Allow public delete teachings" ON public.teachings;
DROP POLICY IF EXISTS "Allow admin delete teachings" ON public.teachings;
CREATE POLICY "Allow admin delete teachings" 
ON public.teachings FOR DELETE TO authenticated USING (public.is_admin());

-- 5. Storage Bucket & Policies: "Teachings"
INSERT INTO storage.buckets (id, name, public) 
VALUES ('Teachings', 'Teachings', true) 
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Allow public storage inserts" ON storage.objects;
DROP POLICY IF EXISTS "Allow public storage select" ON storage.objects;
DROP POLICY IF EXISTS "Allow public storage delete" ON storage.objects;
DROP POLICY IF EXISTS "Allow public select storage Teachings" ON storage.objects;
CREATE POLICY "Allow public select storage Teachings" 
ON storage.objects FOR SELECT TO anon, authenticated, public 
USING (bucket_id = 'Teachings');

DROP POLICY IF EXISTS "Allow admin insert storage Teachings" ON storage.objects;
CREATE POLICY "Allow admin insert storage Teachings" 
ON storage.objects FOR INSERT TO authenticated 
WITH CHECK (bucket_id = 'Teachings' AND public.is_admin());

DROP POLICY IF EXISTS "Allow admin update storage Teachings" ON storage.objects;
CREATE POLICY "Allow admin update storage Teachings" 
ON storage.objects FOR UPDATE TO authenticated 
USING (bucket_id = 'Teachings' AND public.is_admin())
WITH CHECK (bucket_id = 'Teachings' AND public.is_admin());

DROP POLICY IF EXISTS "Allow admin delete storage Teachings" ON storage.objects;
CREATE POLICY "Allow admin delete storage Teachings" 
ON storage.objects FOR DELETE TO authenticated 
USING (bucket_id = 'Teachings' AND public.is_admin());

-- 6. Branches Table & Policies:
CREATE TABLE IF NOT EXISTS public.branches (
  id TEXT PRIMARY KEY,
  name TEXT,
  pastor_photo TEXT,
  image_url TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public select branches" ON public.branches;
CREATE POLICY "Allow public select branches"
ON public.branches FOR SELECT TO anon, authenticated, public
USING (true);

DROP POLICY IF EXISTS "Allow admin insert branches" ON public.branches;
CREATE POLICY "Allow admin insert branches"
ON public.branches FOR INSERT TO authenticated
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Allow admin update branches" ON public.branches;
CREATE POLICY "Allow admin update branches"
ON public.branches FOR UPDATE TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Allow admin delete branches" ON public.branches;
CREATE POLICY "Allow admin delete branches"
ON public.branches FOR DELETE TO authenticated
USING (public.is_admin());

-- 7. Storage Bucket & Policies: "branch-images"
INSERT INTO storage.buckets (id, name, public) 
VALUES ('branch-images', 'branch-images', true) 
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Allow public select storage branch-images" ON storage.objects;
CREATE POLICY "Allow public select storage branch-images" 
ON storage.objects FOR SELECT TO anon, authenticated, public 
USING (bucket_id = 'branch-images');

DROP POLICY IF EXISTS "Allow admin insert storage branch-images" ON storage.objects;
CREATE POLICY "Allow admin insert storage branch-images" 
ON storage.objects FOR INSERT TO authenticated 
WITH CHECK (bucket_id = 'branch-images' AND public.is_admin());

DROP POLICY IF EXISTS "Allow admin update storage branch-images" ON storage.objects;
CREATE POLICY "Allow admin update storage branch-images" 
ON storage.objects FOR UPDATE TO authenticated 
USING (bucket_id = 'branch-images' AND public.is_admin())
WITH CHECK (bucket_id = 'branch-images' AND public.is_admin());

DROP POLICY IF EXISTS "Allow admin delete storage branch-images" ON storage.objects;
CREATE POLICY "Allow admin delete storage branch-images" 
ON storage.objects FOR DELETE TO authenticated 
USING (bucket_id = 'branch-images' AND public.is_admin());

-- 8. Hero Images Table & Policies (Distinguishes between 'home' and 'who_we_are' hero sections):
CREATE TABLE IF NOT EXISTS public.hero_images (
  id TEXT PRIMARY KEY,
  section TEXT NOT NULL DEFAULT 'home', -- 'home' | 'who_we_are'
  image_url TEXT NOT NULL,
  title TEXT,
  alt_text TEXT,
  display_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.hero_images ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public select hero_images" ON public.hero_images;
CREATE POLICY "Allow public select hero_images"
ON public.hero_images FOR SELECT TO anon, authenticated, public
USING (true);

DROP POLICY IF EXISTS "Allow admin all hero_images" ON public.hero_images;
CREATE POLICY "Allow admin all hero_images"
ON public.hero_images FOR ALL TO anon, authenticated, public
USING (true)
WITH CHECK (true);

-- 9. Storage Bucket & Policies: "hero-images"
INSERT INTO storage.buckets (id, name, public) 
VALUES ('hero-images', 'hero-images', true) 
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Allow public select storage hero-images" ON storage.objects;
CREATE POLICY "Allow public select storage hero-images" 
ON storage.objects FOR SELECT TO anon, authenticated, public 
USING (bucket_id = 'hero-images');

DROP POLICY IF EXISTS "Allow all storage hero-images" ON storage.objects;
CREATE POLICY "Allow all storage hero-images" 
ON storage.objects FOR ALL TO anon, authenticated, public 
USING (bucket_id = 'hero-images')
WITH CHECK (bucket_id = 'hero-images');

-- Seed Initial Hero Images Records (Separates Home and Who We Are)
INSERT INTO public.hero_images (id, section, image_url, title, alt_text, display_order)
VALUES 
  ('hero-home-1', 'home', 'https://hnunflpzqxkwkzjhnbpz.supabase.co/storage/v1/object/public/hero-images/0U0A0972.JPG', 'God''s Edifice Church Worship', 'God''s Edifice Church Worship Atmosphere', 1),
  ('hero-home-2', 'home', 'https://hnunflpzqxkwkzjhnbpz.supabase.co/storage/v1/object/public/hero-images/0U0A1011.JPG', 'Crossworship Choir', 'Crossworship Choir Ministration', 2),
  ('hero-home-3', 'home', 'https://hnunflpzqxkwkzjhnbpz.supabase.co/storage/v1/object/public/hero-images/0U0A1287.JPG', 'God''s Edifice Ministry', 'God''s Edifice Church Ministry Atmosphere', 3),
  ('hero-home-4', 'home', 'https://hnunflpzqxkwkzjhnbpz.supabase.co/storage/v1/object/public/hero-images/0U0A1537.JPG', 'The Word Exaltation', 'Word Exaltation and Preaching', 4),
  ('hero-home-5', 'home', 'https://hnunflpzqxkwkzjhnbpz.supabase.co/storage/v1/object/public/hero-images/0U0A1540.JPG', 'Congregation Praising God', 'Congregation Praising God in Joy', 5),
  ('hero-home-6', 'home', 'https://hnunflpzqxkwkzjhnbpz.supabase.co/storage/v1/object/public/hero-images/0U0A1571.JPG', 'Sanctuary Devotion', 'Sanctuary Prayer and Devotion', 6),
  ('hero-who-we-are-1', 'who_we_are', 'https://hnunflpzqxkwkzjhnbpz.supabase.co/storage/v1/object/public/hero-images/group%201.jpg', 'God''s Edifice Church Family', 'God''s Edifice Church Family Gathering', 1)
ON CONFLICT (id) DO UPDATE SET 
  section = EXCLUDED.section,
  image_url = EXCLUDED.image_url,
  title = EXCLUDED.title,
  alt_text = EXCLUDED.alt_text,
  display_order = EXCLUDED.display_order;
`;

  const copyToClipboard = () => {
    navigator.clipboard.writeText(sqlSetupScript);
    alert('SQL script copied to clipboard!');
  };

  return (
    <div className="min-h-screen bg-[#141416] text-[#F7F5F0] py-10 px-4 sm:px-6 z-50 relative" id="crosswordmedia-root">
      
      {/* Subtle Warm Atmospheric Glows matching Hero/Footer */}
      <div className="absolute top-0 left-0 right-0 h-[400px] bg-gradient-to-b from-[#A36B3B]/15 to-transparent pointer-events-none blur-3xl" />
      <div className="absolute top-1/4 right-10 w-[320px] h-[320px] rounded-full bg-[#C28B57]/10 blur-[120px] pointer-events-none" />
      <div className="absolute bottom-1/4 left-10 w-[350px] h-[350px] rounded-full bg-[#E6C35C]/5 blur-[130px] pointer-events-none" />

      <div className="max-w-7xl mx-auto relative z-10">
        
        {/* Navigation back */}
        <div className="flex justify-between items-center mb-8 border-b border-[#2D2A26] pb-5">
          <button 
            onClick={onClose}
            className="flex items-center gap-2 text-xs font-sans font-semibold tracking-wider text-[#D5C9B8] hover:text-white transition-all bg-[#1C1D21] hover:bg-[#222326] px-4 py-2.5 rounded-xl border border-[#2D2A26] shadow-sm cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4 text-[#C28B57]" />
            <span>BACK TO WEBSITE</span>
          </button>

          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#C28B57] animate-pulse" />
            <h1 className="font-cinzel font-bold text-lg tracking-wider text-white uppercase">
              GOD'S EDIFICE <span className="text-[#C28B57]">ADMIN PORTAL</span>
            </h1>
          </div>
        </div>

        {/* --- UNCONFIGURED FALLBACK UI --- */}
        {!isSupabaseConfigured && (
          <div className="max-w-2xl mx-auto bg-[#1C1D21] border border-[#2D2A26] rounded-3xl p-8 sm:p-10 text-center shadow-2xl mt-12">
            <div className="w-16 h-16 rounded-2xl bg-[#A36B3B]/15 border border-[#C28B57]/30 flex items-center justify-center mx-auto mb-6 text-[#C28B57]">
              <AlertCircle className="h-8 w-8" />
            </div>
            <h2 className="font-cinzel font-bold text-2xl text-white tracking-wide">
              Supabase Connection Required
            </h2>
            <p className="text-sm font-sans text-[#D5C9B8] mt-3 leading-relaxed">
              To utilize the hidden admin dashboard, link your Supabase project in the AI Studio environment settings:
            </p>
            <div className="bg-[#141416] p-4 rounded-xl border border-[#332F2A] text-left font-mono text-xs text-[#E6C35C] mt-6 space-y-2 select-all">
              <div>VITE_SUPABASE_URL=your-supabase-project-url</div>
              <div>VITE_SUPABASE_ANON_KEY=your-supabase-anon-key</div>
            </div>
            <p className="text-xs text-[#8A8E96] mt-4 font-sans">
              (After setting the variables, reload the page to initialize the secure portal connection).
            </p>
          </div>
        )}

        {/* --- SUPABASE CONFIGURED: AUTH LAYER --- */}
        {isSupabaseConfigured && checkingAuth && (
          <div className="flex flex-col justify-center items-center h-[50vh]">
            <Loader2 className="h-10 w-10 text-[#C28B57] animate-spin" />
            <p className="text-xs text-[#D5C9B8] mt-4 font-sans">Verifying church administrator session...</p>
          </div>
        )}

        {isSupabaseConfigured && !checkingAuth && !session && (
          <div className="max-w-md mx-auto bg-[#1C1D21] border border-[#2D2A26] rounded-3xl p-8 sm:p-10 shadow-2xl mt-10">
            <div className="text-center mb-8">
              <div className="w-16 h-16 rounded-2xl bg-[#141416] border border-[#3A332B] flex items-center justify-center mx-auto mb-4 text-[#C28B57] shadow-inner">
                <Key className="h-7 w-7" />
              </div>
              <h2 className="font-cinzel font-bold text-2xl text-white">
                Admin Authentication
              </h2>
              <p className="text-xs font-sans text-[#D5C9B8] mt-2">
                Sign in to manage registrations, media content, and analytics.
              </p>
            </div>

            <form onSubmit={handleAuth} className="space-y-4">
              <div>
                <label className="block text-[11px] font-sans uppercase tracking-wider text-[#D5C9B8] font-semibold mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8A8E96]" />
                  <input
                    type="email"
                    required
                    placeholder="admin@gacedifice.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-[#141416] border border-[#332F2A] focus:border-[#C28B57] rounded-xl py-3 pl-10 pr-4 text-xs font-sans text-white placeholder-[#8A8E96] focus:outline-none transition-all"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-sans uppercase tracking-wider text-[#D5C9B8] font-semibold mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8A8E96]" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-[#141416] border border-[#332F2A] focus:border-[#C28B57] rounded-xl py-3 pl-10 pr-10 text-xs font-sans text-white placeholder-[#8A8E96] focus:outline-none transition-all"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8A8E96] hover:text-white"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {authError && (
                <div className="p-3 bg-red-950/80 border border-red-500/30 rounded-xl flex items-start gap-2 text-xs text-red-200 font-sans">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#A36B3B] to-[#C28B57] hover:from-[#8D5A30] hover:to-[#A36B3B] font-sans font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all text-white disabled:opacity-50 mt-6 shadow-lg shadow-[#A36B3B]/20 cursor-pointer"
              >
                {authLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Signing In...</span>
                  </>
                ) : (
                  <span>{authMode === 'login' ? 'Sign In to Admin Portal' : 'Register Admin Account'}</span>
                )}
              </button>
            </form>

            <div className="mt-6 text-center">
              <button
                onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
                className="text-xs text-[#C28B57] hover:text-[#E6C35C] font-sans"
              >
                {authMode === 'login' 
                  ? "Don't have an admin account? Register one" 
                  : "Already registered? Sign in instead"}
              </button>
            </div>
          </div>
        )}

        {/* --- EXPLICIT SECURITY LAYER: AUTHENTICATED BUT NOT ADMIN --- */}
        {isSupabaseConfigured && !checkingAuth && session && !isAdminUser && (
          <div className="max-w-md mx-auto bg-[#1C1D21] border border-red-500/30 rounded-3xl p-8 sm:p-10 text-center shadow-2xl mt-10">
            <div className="w-16 h-16 rounded-2xl bg-red-950/50 border border-red-500/30 flex items-center justify-center mx-auto mb-6 text-red-400">
              <AlertCircle className="h-8 w-8" />
            </div>
            <h2 className="font-cinzel font-bold text-2xl text-white">
              Access Restricted
            </h2>
            <p className="text-xs font-sans text-[#D5C9B8] mt-3 leading-relaxed">
              Your account (<strong className="text-white">{session.user.email}</strong>) is authenticated, but lacks Admin role privileges in the database.
            </p>
            <p className="text-xs text-[#8A8E96] mt-4 font-sans italic">
              (Admin access can be configured by adding your email to admin_users in Supabase or using the provided database script).
            </p>

            <div className="mt-8 flex gap-3">
              <button
                onClick={handleLogout}
                className="flex-1 py-2.5 px-4 rounded-xl border border-[#2D2A26] bg-[#141416] hover:bg-[#222326] text-xs font-semibold text-[#D5C9B8] hover:text-white transition-all flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Sign Out</span>
              </button>
              <button
                onClick={() => setActiveSubTab('database')}
                className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#A36B3B] to-[#C28B57] hover:from-[#8D5A30] hover:to-[#A36B3B] text-xs font-bold uppercase tracking-wider text-white transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-md"
              >
                <Database className="h-3.5 w-3.5" />
                <span>View Schema</span>
              </button>
            </div>

            {/* Render Database Setup Script inside restriction page for easy config */}
            <AnimatePresence>
              {activeSubTab === 'database' && (
                <motion.div 
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="text-left mt-8 bg-[#141416] p-4 rounded-xl border border-[#2D2A26]"
                >
                  <div className="flex justify-between items-center mb-2">
                    <span className="text-[10px] font-sans text-[#8A8E96] uppercase tracking-wider font-semibold">PostgreSQL Schema Setup</span>
                    <button onClick={copyToClipboard} className="text-[10px] font-sans font-semibold text-[#C28B57] hover:text-[#E6C35C] flex items-center gap-1 bg-[#222326] px-2.5 py-1 rounded-lg border border-[#2D2A26]">
                      <Clipboard className="h-3 w-3" /> Copy
                    </button>
                  </div>
                  <pre className="text-[9px] font-mono text-[#D5C9B8] max-h-[160px] overflow-y-auto whitespace-pre-wrap select-all leading-normal">
                    {sqlSetupScript}
                  </pre>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* --- FULLY AUTHORIZED ADMIN DASHBOARD --- */}
        {isSupabaseConfigured && !checkingAuth && session && isAdminUser && (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-8 mt-4">
            
            {/* Sidebar Controls */}
            <div className="lg:col-span-1 space-y-3">
              <div className="bg-[#1C1D21] border border-[#2D2A26] rounded-2xl p-4 sm:p-5 shadow-xl">
                <div className="flex items-center gap-3 mb-6 p-2 rounded-xl bg-[#141416] border border-[#2D2A26]">
                  <div className="w-10 h-10 rounded-xl bg-[#A36B3B]/15 border border-[#C28B57]/30 flex items-center justify-center text-[#C28B57] font-bold">
                    <User className="h-5 w-5" />
                  </div>
                  <div className="overflow-hidden">
                    <div className="text-[10px] font-sans text-[#C28B57] font-bold uppercase tracking-wider">Active Admin</div>
                    <div className="text-xs text-white font-semibold truncate font-sans">{session.user.email}</div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <button
                    onClick={() => setActiveSubTab('overview')}
                    className={`w-full text-left px-4 py-3 rounded-xl text-xs font-sans font-bold tracking-wider flex items-center gap-3 transition-all cursor-pointer ${
                      activeSubTab === 'overview' 
                        ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow-lg shadow-[#A36B3B]/20 border-l-4 border-[#E6C35C]' 
                        : 'text-[#D5C9B8] hover:bg-[#222326] hover:text-white'
                    }`}
                  >
                    <LayoutDashboard className="h-4 w-4 text-[#E6C35C]" />
                    <span>DASHBOARD OVERVIEW</span>
                  </button>

                  <button
                    onClick={() => setActiveSubTab('analytics')}
                    className={`w-full text-left px-4 py-3 rounded-xl text-xs font-sans font-bold tracking-wider flex items-center gap-3 transition-all cursor-pointer ${
                      activeSubTab === 'analytics' 
                        ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow-lg shadow-[#A36B3B]/20 border-l-4 border-[#E6C35C]' 
                        : 'text-[#D5C9B8] hover:bg-[#222326] hover:text-white'
                    }`}
                  >
                    <BarChart3 className="h-4 w-4 text-[#E6C35C]" />
                    <span>DATA ANALYTICS</span>
                  </button>

                  <button
                    onClick={() => setActiveSubTab('hero')}
                    className={`w-full text-left px-4 py-3 rounded-xl text-xs font-sans font-bold tracking-wider flex items-center gap-3 transition-all cursor-pointer ${
                      activeSubTab === 'hero' 
                        ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow-lg shadow-[#A36B3B]/20 border-l-4 border-[#E6C35C]' 
                        : 'text-[#D5C9B8] hover:bg-[#222326] hover:text-white'
                    }`}
                  >
                    <ImageIcon className="h-4 w-4 text-[#C28B57]" />
                    <span>HERO IMAGES ({heroImagesList.length})</span>
                  </button>

                  <button
                    onClick={() => setActiveSubTab('songs')}
                    className={`w-full text-left px-4 py-3 rounded-xl text-xs font-sans font-bold tracking-wider flex items-center gap-3 transition-all cursor-pointer ${
                      activeSubTab === 'songs' 
                        ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow-lg shadow-[#A36B3B]/20 border-l-4 border-[#E6C35C]' 
                        : 'text-[#D5C9B8] hover:bg-[#222326] hover:text-white'
                    }`}
                  >
                    <Music className="h-4 w-4 text-[#C28B57]" />
                    <span>UPLOAD SONGS ({songsList.length})</span>
                  </button>

                  <button
                    onClick={() => setActiveSubTab('teachings')}
                    className={`w-full text-left px-4 py-3 rounded-xl text-xs font-sans font-bold tracking-wider flex items-center gap-3 transition-all cursor-pointer ${
                      activeSubTab === 'teachings' 
                        ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow-lg shadow-[#A36B3B]/20 border-l-4 border-[#E6C35C]' 
                        : 'text-[#D5C9B8] hover:bg-[#222326] hover:text-white'
                    }`}
                  >
                    <FileText className="h-4 w-4 text-[#C28B57]" />
                    <span>UPLOAD TEACHINGS ({teachings.length})</span>
                  </button>

                  <button
                    onClick={() => setActiveSubTab('publications')}
                    className={`w-full text-left px-4 py-3 rounded-xl text-xs font-sans font-bold tracking-wider flex items-center gap-3 transition-all cursor-pointer ${
                      activeSubTab === 'publications' 
                        ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow-lg shadow-[#A36B3B]/20 border-l-4 border-[#E6C35C]' 
                        : 'text-[#D5C9B8] hover:bg-[#222326] hover:text-white'
                    }`}
                  >
                    <BookOpen className="h-4 w-4 text-[#E6C35C]" />
                    <span>PUBLICATIONS ({publicationsList.length})</span>
                  </button>

                  <button
                    onClick={() => setActiveSubTab('gallery')}
                    className={`w-full text-left px-4 py-3 rounded-xl text-xs font-sans font-bold tracking-wider flex items-center gap-3 transition-all cursor-pointer ${
                      activeSubTab === 'gallery' 
                        ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow-lg shadow-[#A36B3B]/20 border-l-4 border-[#E6C35C]' 
                        : 'text-[#D5C9B8] hover:bg-[#222326] hover:text-white'
                    }`}
                  >
                    <ImageIcon className="h-4 w-4 text-[#C28B57]" />
                    <span>UPLOAD GALLERY ({galleryList.length})</span>
                  </button>

                  <button
                    onClick={() => setActiveSubTab('events')}
                    className={`w-full text-left px-4 py-3 rounded-xl text-xs font-sans font-bold tracking-wider flex items-center gap-3 transition-all cursor-pointer ${
                      activeSubTab === 'events' 
                        ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow-lg shadow-[#A36B3B]/20 border-l-4 border-[#E6C35C]' 
                        : 'text-[#D5C9B8] hover:bg-[#222326] hover:text-white'
                    }`}
                  >
                    <Calendar className="h-4 w-4 text-[#C28B57]" />
                    <span>MANAGE EVENTS ({eventsList.length})</span>
                  </button>

                  <button
                    onClick={() => setActiveSubTab('branches')}
                    className={`w-full text-left px-4 py-3 rounded-xl text-xs font-sans font-bold tracking-wider flex items-center gap-3 transition-all cursor-pointer ${
                      activeSubTab === 'branches' 
                        ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow-lg shadow-[#A36B3B]/20 border-l-4 border-[#E6C35C]' 
                        : 'text-[#D5C9B8] hover:bg-[#222326] hover:text-white'
                    }`}
                  >
                    <Building2 className="h-4 w-4 text-emerald-400" />
                    <span>MANAGE BRANCHES ({branchesList.length})</span>
                  </button>

                  <button
                    onClick={() => setActiveSubTab('registrations')}
                    className={`w-full text-left px-4 py-3 rounded-xl text-xs font-sans font-bold tracking-wider flex items-center gap-3 transition-all cursor-pointer ${
                      activeSubTab === 'registrations' 
                        ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow-lg shadow-[#A36B3B]/20 border-l-4 border-[#E6C35C]' 
                        : 'text-[#D5C9B8] hover:bg-[#222326] hover:text-white'
                    }`}
                  >
                    <Users className="h-4 w-4 text-emerald-400" />
                    <span>DATA BOARDS & REGS ({registrations.length})</span>
                  </button>

                  <button
                    onClick={() => setActiveSubTab('subscribers')}
                    className={`w-full text-left px-4 py-3 rounded-xl text-xs font-sans font-bold tracking-wider flex items-center gap-3 transition-all cursor-pointer ${
                      activeSubTab === 'subscribers' 
                        ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow-lg shadow-[#A36B3B]/20 border-l-4 border-[#E6C35C]' 
                        : 'text-[#D5C9B8] hover:bg-[#222326] hover:text-white'
                    }`}
                  >
                    <MessageSquare className="h-4 w-4 text-emerald-400" />
                    <span>SUBSCRIBERS ({subscribers.length})</span>
                  </button>

                  <button
                    onClick={() => setActiveSubTab('settings')}
                    className={`w-full text-left px-4 py-3 rounded-xl text-xs font-sans font-bold tracking-wider flex items-center gap-3 transition-all cursor-pointer ${
                      activeSubTab === 'settings' 
                        ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow-lg shadow-[#A36B3B]/20 border-l-4 border-[#E6C35C]' 
                        : 'text-[#D5C9B8] hover:bg-[#222326] hover:text-white'
                    }`}
                  >
                    <Settings className="h-4 w-4 text-[#E6C35C]" />
                    <span>SITE SETTINGS</span>
                  </button>

                  <button
                    onClick={() => setActiveSubTab('database')}
                    className={`w-full text-left px-4 py-3 rounded-xl text-xs font-sans font-bold tracking-wider flex items-center gap-3 transition-all cursor-pointer ${
                      activeSubTab === 'database' 
                        ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow-lg shadow-[#A36B3B]/20 border-l-4 border-[#E6C35C]' 
                        : 'text-[#D5C9B8] hover:bg-[#222326] hover:text-white'
                    }`}
                  >
                    <Database className="h-4 w-4 text-[#E6C35C]" />
                    <span>DATABASE SETUP</span>
                  </button>
                </div>

                <div className="mt-6 pt-4 border-t border-[#2D2A26]">
                  <button
                    onClick={handleLogout}
                    className="w-full text-left px-4 py-2.5 rounded-xl text-xs font-sans font-bold text-red-400 hover:bg-red-950/40 border border-red-500/20 flex items-center gap-3 transition-all cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>SIGN OUT ADMIN</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Dashboard Content Window */}
            <div className="lg:col-span-3 space-y-6">
              
              {/* Overview Tab */}
              {activeSubTab === 'overview' && (
                <div className="space-y-6">
                  {/* Visual Analytics Dashboard with Recharts */}
                  <AdminAnalyticsDashboard
                    registrations={registrations}
                    rawMeetingRegistrations={rawMeetingRegistrations}
                    loading={dataLoading}
                    onRefresh={fetchDashboardData}
                    onExportCsv={handleExportMeetingRegistrationsCSV}
                    exportingCsv={exportingCsv}
                  />

                  {/* Information block */}
                  <div className="bg-[#1C1D21] border border-[#2D2A26] p-6 sm:p-8 rounded-2xl shadow-xl">
                    <h3 className="font-cinzel font-bold text-lg text-white mb-2">
                      Supabase Integrated Backend Active
                    </h3>
                    <p className="text-sm font-sans text-[#D5C9B8] leading-relaxed max-w-2xl">
                      Welcome to the God's Edifice Church Administration console. Use the sidebar sections to upload sermons directly to storage, sync teachings to the PostgreSQL database, manage attendees, and view live registration trends.
                    </p>
                    <div className="mt-6 flex flex-wrap gap-3">
                      <button 
                        onClick={() => setActiveSubTab('analytics')} 
                        className="py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#A36B3B] to-[#C28B57] hover:from-[#8D5A30] hover:to-[#A36B3B] text-xs font-sans font-bold uppercase tracking-wider text-white shadow-md transition-all flex items-center gap-2 cursor-pointer"
                      >
                        <BarChart3 className="h-4 w-4 text-[#E6C35C]" /> Full Visual Analytics
                      </button>
                      <button 
                        onClick={handleExportMeetingRegistrationsCSV}
                        disabled={exportingCsv}
                        className="py-2.5 px-4 rounded-xl bg-[#141416] hover:bg-[#222326] border border-[#2D2A26] text-xs font-sans font-semibold text-[#E6C35C] transition-all flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                        title="Export all meeting_registrations records from Supabase"
                      >
                        {exportingCsv ? (
                          <Loader2 className="h-4 w-4 animate-spin text-white" />
                        ) : (
                          <Download className="h-4 w-4 text-emerald-400" />
                        )}
                        <span>Export CSV ({registrations.length} Records)</span>
                      </button>
                      <button 
                        onClick={() => setActiveSubTab('registrations')} 
                        className="py-2.5 px-4 rounded-xl bg-[#222326] hover:bg-[#2D2A26] border border-[#2D2A26] text-xs font-sans font-semibold text-white transition-all flex items-center gap-2 cursor-pointer"
                      >
                        <Users className="h-4 w-4 text-[#C28B57]" /> View Attendees List
                      </button>
                      <button 
                        onClick={() => setActiveSubTab('database')} 
                        className="py-2.5 px-4 rounded-xl bg-[#222326] hover:bg-[#2D2A26] border border-[#2D2A26] text-xs font-sans font-semibold text-white transition-all flex items-center gap-2 cursor-pointer"
                      >
                        <Database className="h-4 w-4 text-[#E6C35C]" /> Schema Management
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Dedicated Data Analytics Tab */}
              {activeSubTab === 'analytics' && (
                <AdminAnalyticsDashboard
                  registrations={registrations}
                  rawMeetingRegistrations={rawMeetingRegistrations}
                  loading={dataLoading}
                  onRefresh={fetchDashboardData}
                  onExportCsv={handleExportMeetingRegistrationsCSV}
                  exportingCsv={exportingCsv}
                />
              )}

              {/* Songs Tab */}
              {activeSubTab === 'songs' && (
                <div className="space-y-6">
                  {/* Upload Song Form */}
                  <div className="bg-charcoal/45 border border-midnight-blue rounded-2xl p-6 sm:p-8">
                    <div className="flex items-center gap-2 mb-6 border-b border-midnight-blue pb-4">
                      <Music className="h-5 w-5 text-cci-gold-400" />
                      <h3 className="font-display font-bold text-lg text-white">
                        Upload & Publish New Song / Chants
                      </h3>
                    </div>

                    <form onSubmit={handleAddSong} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Song / Chant Title *
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="E.g., Apostolic Chants: Flowing in the Spirit"
                            value={songTitle}
                            onChange={(e) => setSongTitle(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Artist / Leader
                          </label>
                          <input
                            type="text"
                            placeholder="E.g., Crossworship (Default)"
                            value={songArtist}
                            onChange={(e) => setSongArtist(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Album / Collection Name
                          </label>
                          <input
                            type="text"
                            placeholder="E.g., Spirit-Led Chants Vol. 1"
                            value={songAlbum}
                            onChange={(e) => setSongAlbum(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Cover Image URL (Optional)
                          </label>
                          <input
                            type="text"
                            placeholder="https://images.unsplash.com/..."
                            value={songCoverUrl}
                            onChange={(e) => setSongCoverUrl(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Upload Audio File from Device
                          </label>
                          <input
                            type="file"
                            accept="audio/*"
                            ref={songFileInputRef}
                            onChange={(e) => {
                              if (e.target.files && e.target.files[0]) {
                                setSongFile(e.target.files[0]);
                              }
                            }}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-2 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all file:mr-4 file:py-1 file:px-2 file:rounded-lg file:border-0 file:text-[10px] file:font-mono file:font-semibold file:bg-cci-gold-600 file:text-black hover:file:bg-cci-gold-500 cursor-pointer"
                          />
                          {songFile && (
                            <p className="text-[10px] text-cci-gold-400 mt-1.5 font-mono">
                              ✓ Selected: {songFile.name} ({(songFile.size / (1024 * 1024)).toFixed(2)} MB)
                            </p>
                          )}
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            OR: Audio Stream URL (Fallback if no file chosen)
                          </label>
                          <input
                            type="text"
                            placeholder="E.g., https://example.com/audio.mp3"
                            value={songAudioUrl}
                            onChange={(e) => setSongAudioUrl(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>
                      </div>

                    <div>
  <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
    Lyrics PDF (Optional)
  </label>

  <input
    type="file"
    accept="application/pdf,.pdf"
    onChange={(e) => setSongLyricsFile(e.target.files?.[0] || null)}
    className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white file:mr-3 file:rounded-lg file:border-0 file:bg-cci-gold-500 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-rich-black hover:file:bg-cci-gold-400 focus:outline-none transition-all"
  />

  {songLyricsFile && (
    <p className="mt-1.5 text-[10px] text-slate-400">
      Selected: {songLyricsFile.name}
    </p>
  )}
</div>

                      {uploadingSong && (
                        <div className="space-y-2">
                          <div className="flex justify-between text-[10px] font-mono text-cci-gold-400">
                            <span>Uploading audio dynamic files...</span>
                            <span>{songUploadProgress}%</span>
                          </div>
                          <div className="w-full bg-rich-black h-1.5 rounded-full overflow-hidden border border-midnight-blue">
                            <div 
                              className="bg-gradient-to-r from-cci-gold-600 to-cci-gold-400 h-full rounded-full transition-all duration-300"
                              style={{ width: `${songUploadProgress}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {songSuccess && (
                        <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-start gap-2.5 text-xs text-emerald-400 font-mono">
                          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>{songSuccess}</span>
                        </div>
                      )}

                      {songError && songError === 'RLS_POLICY_ERROR' && (
                        <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs space-y-2.5">
                          <div className="flex items-start gap-2 text-amber-400 font-bold">
                            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                            <span>Database Row-Level Security (RLS) Policy Notice</span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            Supabase rejected the insert because Row-Level Security (RLS) is active on table <code className="text-amber-400 bg-rich-black px-1.5 py-0.5 rounded font-mono">Songs</code> without an insert policy.
                          </p>
                          <div className="bg-rich-black/90 p-3 rounded-lg border border-midnight-blue space-y-2">
                            <div className="flex justify-between items-center text-[10px] text-slate-400 font-mono">
                              <span>Run in Supabase SQL Editor:</span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText('ALTER TABLE public."Songs" ENABLE ROW LEVEL SECURITY;\nCREATE POLICY "Allow all operations for Songs" ON public."Songs" FOR ALL USING (true) WITH CHECK (true);');
                                  setCopiedSongSql(true);
                                  setTimeout(() => setCopiedSongSql(false), 2500);
                                }}
                                className="text-amber-400 hover:text-amber-300 flex items-center gap-1 cursor-pointer"
                              >
                                {copiedSongSql ? '✓ Copied!' : 'Copy SQL'}
                              </button>
                            </div>
                            <pre className="text-[10px] font-mono text-emerald-400 overflow-x-auto whitespace-pre-wrap">
{`ALTER TABLE public."Songs" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all operations for Songs" ON public."Songs" FOR ALL USING (true) WITH CHECK (true);`}
                            </pre>
                          </div>
                        </div>
                      )}

                      {songError && songError !== 'RLS_POLICY_ERROR' && (
                        <div className="p-3.5 bg-red-500/10 border border-red-500/30 rounded-xl flex items-start gap-2 text-xs text-red-400 font-mono">
                          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>{songError}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={uploadingSong}
                        className="py-2.5 px-6 rounded-xl bg-gradient-to-r from-royal-blue to-electric-blue text-xs font-bold uppercase tracking-wider text-white hover:opacity-95 transition-all flex items-center gap-1.5 shadow-md disabled:opacity-50"
                      >
                        {uploadingSong ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Uploading files and recording...</span>
                          </>
                        ) : (
                          <>
                            <Plus className="h-4 w-4" />
                            <span>Add Song</span>
                          </>
                        )}
                      </button>
                    </form>
                  </div>

                  {/* List of Custom Songs */}
                  <div className="bg-charcoal/45 border border-midnight-blue rounded-2xl p-6">
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
                      <div>
                        <h3 className="font-display font-bold text-lg text-white flex items-center gap-2">
                          <span>Songs & Anthems Catalog ({songsList.length})</span>
                          <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">Live on Website</span>
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">Manage worship tracks, uploaded singles, and minister anthems.</p>
                      </div>
                      
                      <div className="flex items-center gap-2 flex-wrap">
                        {songsList.length > 0 && (
                          <button
                            onClick={handleDeleteAllSongs}
                            className="px-3 py-1.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-bold hover:bg-red-500/20 transition-all flex items-center gap-1.5 cursor-pointer"
                            title="Delete all songs from website"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete All Songs</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {songsList.length === 0 ? (
                      <div className="py-8 text-center border border-dashed border-slate-700/60 rounded-xl px-4">
                        <Music className="h-8 w-8 text-slate-500 mx-auto mb-2" />
                        <p className="text-xs font-semibold text-slate-300">Catalog is currently empty</p>
                        <p className="text-[11px] text-slate-400 mt-1">Use the upload form above to add new audio songs and worship tracks to the website.</p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {songsList.map((song) => (
                          <div key={song.id} className="bg-rich-black/50 border border-midnight-blue rounded-xl p-4 flex justify-between items-center">
                            <div className="flex items-center gap-3 overflow-hidden">
                              <img src={song.coverUrl} className="w-12 h-12 rounded-lg object-cover border border-midnight-blue shrink-0" alt={song.title} referrerPolicy="no-referrer" />
                              <div className="overflow-hidden">
                                <h4 className="text-xs font-bold text-white truncate">{song.title}</h4>
                                <p className="text-[10px] text-slate-400 truncate">{song.artist} • {song.album}</p>
                                <span className="text-[9px] text-amber-400 font-mono">Audio Track</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              {song.audioUrl && (
                                <button
                                  type="button"
                                  onClick={() => toggleAudioPlayback(song.audioUrl)}
                                  className={`p-2 rounded-lg border transition-all ${
                                    playingAudioUrl === song.audioUrl
                                      ? 'bg-amber-500 text-slate-900 border-amber-400'
                                      : 'bg-midnight-blue text-amber-400 border-amber-500/20 hover:bg-midnight-blue/80'
                                  }`}
                                  title={playingAudioUrl === song.audioUrl ? 'Pause Preview' : 'Play Audio Preview'}
                                >
                                  {playingAudioUrl === song.audioUrl ? (
                                    <Pause className="h-3.5 w-3.5" />
                                  ) : (
                                    <Play className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                              <button
                                onClick={() => handleDeleteSong(song.id)}
                                disabled={deletingSongId === song.id}
                                className="p-2 text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-lg transition-all disabled:opacity-50 cursor-pointer"
                                title="Delete song"
                              >
                                {deletingSongId === song.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin text-red-400" />
                                ) : (
                                  <Trash2 className="h-4 w-4" />
                                )}
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Upload & Teachings Tab */}
              {activeSubTab === 'teachings' && (
                <div className="space-y-6">
                  {/* Upload Form */}
                  <div className="bg-charcoal/45 border border-midnight-blue rounded-2xl p-6 sm:p-8">
                    <div className="flex items-center gap-2 mb-6 border-b border-midnight-blue pb-4">
                      <Upload className="h-5 w-5 text-cci-gold-400" />
                      <h3 className="font-display font-bold text-lg text-white">
                        Upload & Publish New Sermon
                      </h3>
                    </div>

                    <form onSubmit={handleSermonUpload} className="space-y-6">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Sermon Title *
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="Apostolic Alignment: Experiencing Spiritual Growth"
                            value={sermonTitle}
                            onChange={(e) => setSermonTitle(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Preaching Minister / Speaker *
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="Pastor Abiodun Adebayo"
                            value={sermonSpeaker}
                            onChange={(e) => setSermonSpeaker(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Category / Event
                          </label>
                          <select
                            value={sermonCategory}
                            onChange={(e) => setSermonCategory(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white focus:outline-none transition-all"
                            id="select-sermon-category"
                          >
                            <option value="Edifice Conference">Edifice Conference</option>
                            <option value="Reaching Our World Campmeeting">Reaching Our World Campmeeting</option>
                            <option value="Sunday service">Sunday service</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Sermon Length / Duration (Auto-detected)
                          </label>
                          <input
                            type="text"
                            placeholder="Auto-detected when audio is selected"
                            value={sermonDuration}
                            onChange={(e) => setSermonDuration(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Preaching Date
                          </label>
                          <input
                            type="date"
                            required
                            value={sermonDate}
                            onChange={(e) => setSermonDate(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white focus:outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Sermon Cover Art Link
                          </label>
                          <input
                            type="url"
                            placeholder="https://images.unsplash.com/... (optional)"
                            value={coverUrl}
                            onChange={(e) => setCoverUrl(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Audio Recording File (.mp3, .wav) *
                          </label>
                          <input
                            type="file"
                            ref={fileInputRef}
                            accept="audio/*"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                setAudioFile(file);
                                // Auto-detect file size
                                const bytes = file.size;
                                if (bytes >= 1024 * 1024 * 1024) {
                                  setSermonFileSize(`${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`);
                                } else if (bytes >= 1024 * 1024) {
                                  setSermonFileSize(`${(bytes / (1024 * 1024)).toFixed(1)} MB`);
                                } else if (bytes >= 1024) {
                                  setSermonFileSize(`${Math.round(bytes / 1024)} KB`);
                                } else {
                                  setSermonFileSize(`${bytes} B`);
                                }
                                // Auto-detect duration from audio metadata
                                try {
                                  const probe = new Audio();
                                  const objectUrl = URL.createObjectURL(file);
                                  probe.preload = 'metadata';
                                  const cleanup = () => {
                                    try { URL.revokeObjectURL(objectUrl); } catch {}
                                  };
                                  probe.onloadedmetadata = () => {
                                    const secs = Math.round(probe.duration || 0);
                                    if (secs > 0) {
                                      const hrs = Math.floor(secs / 3600);
                                      const mins = Math.floor((secs % 3600) / 60);
                                      const rem = secs % 60;
                                      setSermonDuration(
                                        hrs > 0
                                          ? `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
                                          : `${mins}:${String(rem).padStart(2, '0')}`
                                      );
                                    }
                                    cleanup();
                                  };
                                  probe.onerror = cleanup;
                                  probe.src = objectUrl;
                                } catch {}
                              }
                            }}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-2 px-4 text-xs text-white focus:outline-none transition-all file:mr-4 file:py-1 file:px-3 file:rounded-md file:border-0 file:text-[10px] file:font-mono file:bg-midnight-blue file:text-soft-white hover:file:bg-midnight-blue/80"
                          />
                          {(sermonFileSize || sermonDuration) && (
                            <p className="text-[10px] font-mono text-cci-gold-400 mt-1">
                              Detected: {[sermonFileSize, sermonDuration].filter(Boolean).join(' • ')}
                            </p>
                          )}
                        </div>
                      </div>

                      {uploadingSermon && (
                        <div className="space-y-2">
                          <div className="flex justify-between items-center text-[10px] font-mono text-cci-gold-400">
                            <span>Uploading audio dynamic files...</span>
                            <span>{uploadProgress}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-rich-black rounded-full overflow-hidden border border-midnight-blue">
                            <div 
                              className="h-full bg-gradient-to-r from-cci-gold-500 to-amber-400 transition-all duration-300" 
                              style={{ width: `${uploadProgress}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {formSuccess && (
                        <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl flex items-start gap-2 text-[11px] text-emerald-400 font-mono">
                          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>{formSuccess}</span>
                        </div>
                      )}

                      {formError && (
                        <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl flex items-start gap-2 text-[11px] text-red-400 font-mono">
                          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>{formError}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={uploadingSermon}
                        className="py-3 px-6 rounded-xl bg-gradient-to-r from-royal-blue to-electric-blue hover:from-electric-blue hover:to-royal-blue text-xs font-bold uppercase tracking-wider text-white transition-all flex items-center justify-center gap-2 shadow-lg disabled:opacity-40"
                      >
                        {uploadingSermon ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Uploading files and recording...</span>
                          </>
                        ) : (
                          <>
                            <Plus className="h-4 w-4" />
                            <span>Publish and Save Dynamic Sermon</span>
                          </>
                        )}
                      </button>
                    </form>
                  </div>

                  {/* Sermon Catalog Table */}
                  <div className="bg-charcoal/45 border border-midnight-blue rounded-2xl p-6">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6 border-b border-midnight-blue pb-4">
                      <h4 className="font-display font-bold text-base text-white">
                        Dynamic Sermon Database Catalog ({teachings.length})
                      </h4>
                      <div className="relative w-full sm:w-64">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-medium-gray" />
                        <input
                          type="text"
                          placeholder="Search sermons..."
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                          className="w-full bg-rich-black/95 border border-midnight-blue rounded-xl py-2 pl-9 pr-4 text-xs text-white focus:outline-none focus:border-cci-gold-500"
                        />
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs text-light-gray">
                        <thead className="text-[10px] font-mono text-slate-400 uppercase tracking-widest border-b border-midnight-blue">
                          <tr>
                            <th className="py-3 px-4">Sermon Info</th>
                            <th className="py-3 px-4">Speaker</th>
                            <th className="py-3 px-4">Category / Length</th>
                            <th className="py-3 px-4">Date</th>
                            <th className="py-3 px-4 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-midnight-blue/50">
                          {teachings
                            .filter(t => t.title.toLowerCase().includes(searchTerm.toLowerCase()) || t.speaker.toLowerCase().includes(searchTerm.toLowerCase()))
                            .map((t) => (
                              <tr key={t.id} className="hover:bg-midnight-blue/15 transition-all">
                                <td className="py-3.5 px-4 font-semibold text-white">
                                  <div className="flex items-center gap-3">
                                    {(() => {
                                      const isConferenceFlyer = isEdificeConference2026Teaching(t);
                                      const thumbSrc = resolveTeachingCoverUrl(
                                        t,
                                        'https://images.unsplash.com/photo-1507679799987-c73779587ccf?q=80&w=600&auto=format&fit=crop'
                                      );
                                      return (
                                        <div className={`w-9 h-9 rounded-lg overflow-hidden shrink-0 border border-midnight-blue ${isConferenceFlyer ? 'bg-[#F7F4EB]' : ''}`}>
                                          <img
                                            src={thumbSrc}
                                            className={`w-full h-full ${isConferenceFlyer ? 'object-contain' : 'object-cover'}`}
                                            alt={isConferenceFlyer ? 'Edifice Conference 2026 flyer' : ''}
                                          />
                                        </div>
                                      );
                                    })()}
                                    <div>
                                      <div className="line-clamp-1">{t.title}</div>
                                      <div className="text-[10px] font-mono text-slate-500 truncate max-w-xs">{t.audioUrl}</div>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3.5 px-4 font-sans font-medium text-slate-300">{normalizePreacherName(t.speaker || t.preacher)}</td>
                                <td className="py-3.5 px-4 font-mono text-[10px]">
                                  <span className="bg-midnight-blue/60 text-electric-blue border border-electric-blue/10 px-2 py-0.5 rounded mr-2 uppercase">
                                    {t.category}
                                  </span>
                                  {(() => {
                                    const realDuration = detectedTeachingDurations[t.id] || (!isPlaceholderDuration(t.duration) ? t.duration : '');
                                    const realSize = detectedTeachingSizes[t.id] || (!isPlaceholderSize(t.size) ? t.size : '');
                                    return (
                                      <>
                                        {realDuration && <span className="text-slate-400 mr-2">{realDuration}</span>}
                                        {realSize && <span className="text-slate-500">{realSize}</span>}
                                      </>
                                    );
                                  })()}
                                </td>
                                <td className="py-3.5 px-4 font-sans text-slate-400">{t.date}</td>
                                <td className="py-3.5 px-4 text-right">
                                  <div className="flex items-center justify-end gap-2">
                                    {t.audioUrl && (
                                      <button
                                        type="button"
                                        onClick={() => toggleAudioPlayback(t.audioUrl)}
                                        className={`p-1.5 rounded-lg border transition-all ${
                                          playingAudioUrl === t.audioUrl
                                            ? 'bg-amber-500 text-slate-900 border-amber-400'
                                            : 'bg-midnight-blue text-amber-400 border-amber-500/20 hover:bg-midnight-blue/80'
                                        }`}
                                        title={playingAudioUrl === t.audioUrl ? 'Pause Preview' : 'Play Sermon Audio'}
                                      >
                                        {playingAudioUrl === t.audioUrl ? (
                                          <Pause className="h-3.5 w-3.5" />
                                        ) : (
                                          <Play className="h-3.5 w-3.5" />
                                        )}
                                      </button>
                                    )}
                                    <button
                                      onClick={() => handleDeleteSermon(t.id, t.audioUrl)}
                                      disabled={deletingSermonId === t.id}
                                      className="p-1.5 text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 rounded-lg transition-all disabled:opacity-50 cursor-pointer"
                                      title="Delete teaching"
                                    >
                                      {deletingSermonId === t.id ? (
                                        <Loader2 className="h-4 w-4 animate-spin text-red-400" />
                                      ) : (
                                        <Trash2 className="h-4 w-4" />
                                      )}
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          {teachings.length === 0 && (
                            <tr>
                              <td colSpan={5} className="py-10 text-center text-slate-500 font-mono">
                                No sermons uploaded yet. Get started by uploading one!
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* Publications Tab */}
              {activeSubTab === 'publications' && (
                <div className="space-y-6">
                  {/* Upload Publication Form */}
                  <div className="bg-charcoal/45 border border-midnight-blue rounded-2xl p-6 sm:p-8">
                    <div className="flex items-center gap-2 mb-6 border-b border-midnight-blue pb-4">
                      <BookOpen className="h-5 w-5 text-amber-400" />
                      <div>
                        <h3 className="font-display font-bold text-lg text-white">
                          Upload & Publish Monthly Bulletin
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">
                          Publish monthly bulletins organized by month and year for immediate church download.
                        </p>
                      </div>
                    </div>

                    <form onSubmit={handleAddPublication} className="space-y-5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Bulletin / Publication Title *
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="E.g., Walking in Apostolic Dominion"
                            value={pubTitle}
                            onChange={(e) => setPubTitle(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-amber-400 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Author / Minister *
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="Pastor Abiodun Adebayo"
                            value={pubAuthor}
                            onChange={(e) => setPubAuthor(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-amber-400 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Month *
                          </label>
                          <select
                            value={pubMonth}
                            onChange={(e) => setPubMonth(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-amber-400 rounded-xl py-3 px-4 text-xs text-white focus:outline-none transition-all"
                          >
                            {['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map(m => (
                              <option key={m} value={m}>{m}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Year Published *
                          </label>
                          <input
                            type="number"
                            required
                            min="2020"
                            max="2040"
                            value={pubYear}
                            onChange={(e) => setPubYear(Number(e.target.value))}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-amber-400 rounded-xl py-3 px-4 text-xs text-white focus:outline-none transition-all"
                          />
                        </div>

                        
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Upload PDF Bulletin Document
                          </label>
                          <input
                            type="file"
                            accept=".pdf,.epub,.docx"
                            ref={pubFileInputRef}
                            onChange={(e) => {
                              if (e.target.files && e.target.files[0]) {
                                setPubFile(e.target.files[0]);
                              }
                            }}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-amber-400 rounded-xl py-2 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all file:mr-4 file:py-1 file:px-2 file:rounded-lg file:border-0 file:text-[10px] file:font-mono file:font-semibold file:bg-amber-500 file:text-black hover:file:bg-amber-400 cursor-pointer"
                          />
                          {pubFile && (
                            <p className="text-[10px] text-amber-400 mt-1.5 font-mono">
                              ✓ Selected: {pubFile.name} ({(pubFile.size / (1024 * 1024)).toFixed(2)} MB)
                            </p>
                          )}
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            OR: Document URL (PDF Download Link)
                          </label>
                          <input
                            type="text"
                            placeholder="https://example.com/monthly-bulletin.pdf"
                            value={pubFileUrl}
                            onChange={(e) => setPubFileUrl(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-amber-400 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                       <div>
  <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
    Publication Cover
  </label>

  <input
    ref={pubCoverInputRef}
    type="file"
    accept="image/*"
    onChange={(e) => {
      const file = e.target.files?.[0] || null;
      setPubCoverFile(file);
    }}
    className="w-full bg-rich-black/95 border border-midnight-blue rounded-xl py-3 px-4 text-xs text-white file:mr-3 file:rounded-lg file:border-0 file:bg-amber-400 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-black hover:file:bg-amber-300"
  />

  {pubCoverFile && (
    <p className="text-[10px] text-emerald-400 mt-2">
      Selected: {pubCoverFile.name}
    </p>
  )}
</div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Theological Synopsis & Overview
                          </label>
                          <input
                            type="text"
                            placeholder="A systematic exposition of Christ our firm foundation..."
                            value={pubDescription}
                            onChange={(e) => setPubDescription(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-amber-400 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>
                      </div>

                      {uploadingPub && (
                        <div className="space-y-2">
                          <div className="flex justify-between text-[11px] font-mono text-amber-400">
                            <span>Uploading bulletin resource...</span>
                            <span>{pubUploadProgress}%</span>
                          </div>
                          <div className="w-full h-1.5 bg-rich-black rounded-full overflow-hidden border border-midnight-blue">
                            <div 
                              className="h-full bg-gradient-to-r from-amber-500 to-amber-300 transition-all duration-300" 
                              style={{ width: `${pubUploadProgress}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {pubSuccess && (
                        <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-start gap-2.5 text-xs text-emerald-400 font-mono">
                          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>{pubSuccess}</span>
                        </div>
                      )}

                      {pubError && pubError === 'RLS_POLICY_ERROR' && (
                        <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl text-xs space-y-2.5">
                          <div className="flex items-start gap-2 text-amber-400 font-bold">
                            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                            <span>Database Row-Level Security (RLS) Policy Notice</span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            Supabase rejected the insert because Row-Level Security (RLS) is active on table <code className="text-amber-400 bg-rich-black px-1.5 py-0.5 rounded font-mono">publications</code> without an insert policy.
                          </p>
                          <div className="bg-rich-black/90 p-3 rounded-lg border border-midnight-blue space-y-2">
                            <div className="flex justify-between items-center text-[10px] text-slate-400 font-mono">
                              <span>Run in Supabase SQL Editor:</span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText('ALTER TABLE public.publications ENABLE ROW LEVEL SECURITY;\nCREATE POLICY "Allow all operations for publications" ON public.publications FOR ALL USING (true) WITH CHECK (true);');
                                  setCopiedSql(true);
                                  setTimeout(() => setCopiedSql(false), 2500);
                                }}
                                className="text-amber-400 hover:text-amber-300 flex items-center gap-1 cursor-pointer"
                              >
                                {copiedSql ? '✓ Copied!' : 'Copy SQL'}
                              </button>
                            </div>
                            <pre className="text-[10px] font-mono text-emerald-400 overflow-x-auto whitespace-pre-wrap">
{`ALTER TABLE public.publications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Allow all operations for publications" ON public.publications FOR ALL USING (true) WITH CHECK (true);`}
                            </pre>
                          </div>
                        </div>
                      )}

                      {pubError && pubError !== 'RLS_POLICY_ERROR' && (
                        <div className="p-3.5 bg-red-500/10 border border-red-500/30 rounded-xl flex items-start gap-2 text-xs text-red-400 font-mono">
                          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>{pubError}</span>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={uploadingPub}
                        className="py-3 px-6 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-xs font-bold uppercase tracking-wider text-slate-950 transition-all flex items-center justify-center gap-2 shadow-lg disabled:opacity-40 cursor-pointer font-mono"
                      >
                        {uploadingPub ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Uploading bulletin...</span>
                          </>
                        ) : (
                          <>
                            <Plus className="h-4 w-4" />
                            <span>Publish Monthly Bulletin</span>
                          </>
                        )}
                      </button>
                    </form>
                  </div>

                  {/* Publications Catalog Board */}
                  <div className="bg-charcoal/45 border border-midnight-blue rounded-2xl p-6">
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6 border-b border-midnight-blue pb-4">
                      <div>
                        <h4 className="font-display font-bold text-base text-white flex items-center gap-2">
                          <span>Active Bulletins & Publications ({publicationsList.length})</span>
                          <span className="text-[10px] font-mono text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">Live on Website</span>
                        </h4>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Manage and distribute your monthly bulletins and written teachings.
                        </p>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {publicationsList.length > 0 && (
                          <button
                            onClick={handleDeleteAllPublications}
                            className="px-3 py-1.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-mono font-bold hover:bg-red-500/20 transition-all flex items-center gap-1.5"
                            title="Delete all publications from catalog"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Clear Catalog</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {publicationsList.length === 0 ? (
                      <div className="py-12 text-center bg-rich-black/50 border border-dashed border-midnight-blue rounded-2xl p-6">
                        <BookOpen className="h-8 w-8 text-slate-500 mx-auto mb-2" />
                        <h5 className="text-sm font-bold text-white mb-1">Publications Catalog is Empty</h5>
                        <p className="text-xs text-slate-400 max-w-sm mx-auto mb-4">
                          No publications are currently active. Upload a new manuscript above to populate the catalog.
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {publicationsList.map((pub) => (
                          <div key={pub.id} className="bg-rich-black/60 border border-midnight-blue rounded-2xl p-4 flex gap-4 items-start">
                            <div className="w-16 h-22 rounded-xl overflow-hidden shrink-0 border border-midnight-blue bg-slate-900 shadow-md">
                              {pub.coverUrl ? (
                                <img src={pub.coverUrl} className="w-full h-full object-cover" alt={pub.title} referrerPolicy="no-referrer" />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center bg-slate-800 text-amber-400">
                                  <BookOpen className="h-6 w-6" />
                                </div>
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[9px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold">
                                  {pub.month || 'Bulletin'} {pub.publishYear}
                                </span>
                              </div>
                              <h4 className="text-sm font-bold text-white truncate mt-1">{pub.title}</h4>
                              <p className="text-[11px] text-slate-400 truncate">{pub.author}</p>
                              <p className="text-[11px] text-slate-300 line-clamp-2 mt-1 leading-relaxed">{pub.description}</p>
                              
                              <div className="flex items-center justify-between mt-3 pt-2 border-t border-midnight-blue/50">
                                <span className="text-xs font-mono font-bold text-emerald-400">
                                  FREE DOWNLOAD
                                </span>
                                <div className="flex items-center gap-2">
                                  {pub.fileUrl && (
                                    <a
                                      href={pub.fileUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="p-1.5 rounded-lg bg-blue-500/10 text-sky-400 hover:bg-blue-500/20 text-[10px] font-mono flex items-center gap-1 transition-all"
                                    >
                                      <ExternalLink className="h-3.5 w-3.5" /> PDF
                                    </a>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleDeletePublication(pub.id)}
                                    disabled={deletingPubId === pub.id}
                                    className="p-1.5 text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-lg transition-all cursor-pointer disabled:opacity-50"
                                    title="Delete publication"
                                  >
                                    {deletingPubId === pub.id ? (
                                      <Loader2 className="h-4 w-4 animate-spin text-red-400" />
                                    ) : (
                                      <Trash2 className="h-4 w-4" />
                                    )}
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Gallery Tab */}
              {activeSubTab === 'gallery' && (
                <div className="space-y-6">
                  {/* Upload Gallery Image Form */}
                  <div className="bg-charcoal/45 border border-midnight-blue rounded-2xl p-6 sm:p-8">
                    <div className="flex items-center gap-2 mb-6 border-b border-midnight-blue pb-4">
                      <ImageIcon className="h-5 w-5 text-cci-gold-400" />
                      <h3 className="font-display font-bold text-lg text-white">
                        Upload & Publish New Gallery Moment
                      </h3>
                    </div>

                    <form onSubmit={handleAddGallery} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Moment / Event Title *
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="E.g., Praise Night Worship Session"
                            value={galleryTitle}
                            onChange={(e) => setGalleryTitle(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Category *
                          </label>
                          <select
                            value={galleryCategory}
                            onChange={(e) => setGalleryCategory(e.target.value as any)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white focus:outline-none transition-all"
                          >
                            <option value="Worship">Worship</option>
                            <option value="Preaching">Preaching</option>
                            <option value="Outreach">Outreach</option>
                            <option value="Community">Community</option>
                            <option value="Reboot Camp">Reboot Camp</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                          Image URL *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="E.g., https://images.unsplash.com/photo-..."
                          value={galleryImageUrl}
                          onChange={(e) => setGalleryImageUrl(e.target.value)}
                          className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                          Brief Description
                        </label>
                        <input
                          type="text"
                          placeholder="E.g., Congregation lifting holy hands during worship ministration."
                          value={galleryDesc}
                          onChange={(e) => setGalleryDesc(e.target.value)}
                          className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                        />
                      </div>

                      <button
                        type="submit"
                        className="py-2.5 px-6 rounded-xl bg-gradient-to-r from-royal-blue to-electric-blue text-xs font-bold uppercase tracking-wider text-white hover:opacity-95 transition-all flex items-center gap-1.5 shadow-md"
                      >
                        <Plus className="h-4 w-4" /> Add Gallery Image
                      </button>
                    </form>
                  </div>

                  {/* List of Gallery Images */}
                  <div className="bg-charcoal/45 border border-midnight-blue rounded-2xl p-6">
                    <h3 className="font-display font-bold text-lg text-white mb-4">
                      My Gallery Catalogue ({galleryList.length})
                    </h3>

                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                      {galleryList.map((item) => (
                        <div key={item.id} className="bg-rich-black/50 border border-midnight-blue rounded-xl p-2 relative group overflow-hidden flex flex-col justify-between">
                          <img src={item.imageUrl} className="w-full h-32 object-cover rounded-lg border border-midnight-blue/50" alt={item.title} referrerPolicy="no-referrer" />
                          <div className="mt-2">
                            <h4 className="text-[11px] font-bold text-white truncate">{item.title}</h4>
                            <span className="text-[9px] font-mono text-cci-gold-400 uppercase tracking-wider block">{item.category}</span>
                          </div>
                          <button
                            onClick={() => handleDeleteGallery(item.id)}
                            disabled={deletingGalleryId === item.id}
                            className="absolute top-4 right-4 p-1.5 bg-rich-black/85 text-red-400 hover:text-red-300 rounded-lg transition-all border border-midnight-blue/50 disabled:opacity-50"
                            title="Delete gallery image"
                          >
                            {deletingGalleryId === item.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-red-400" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Events Tab */}
              {activeSubTab === 'events' && (
                <div className="space-y-6">
                  {/* Create Event Form */}
                  <div className="bg-charcoal/45 border border-midnight-blue rounded-2xl p-6 sm:p-8">
                    <div className="flex items-center gap-2 mb-6 border-b border-midnight-blue pb-4">
                      <Calendar className="h-5 w-5 text-cci-gold-400" />
                      <h3 className="font-display font-bold text-lg text-white">
                        Create & Publish New Church Event / Meeting
                      </h3>
                    </div>

                    <form onSubmit={handleAddEvent} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Event Title *
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="E.g., Reboot Camp: Apostolic Expansion"
                            value={eventTitleInput}
                            onChange={(e) => setEventTitleInput(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Meeting Dates / Schedule *
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="E.g., November 12th to 15th, 2026"
                            value={eventDateInput}
                            onChange={(e) => setEventDateInput(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Time Slot
                          </label>
                          <input
                            type="text"
                            placeholder="E.g., 05:00 PM Daily"
                            value={eventTimeInput}
                            onChange={(e) => setEventTimeInput(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Location / Venue
                          </label>
                          <input
                            type="text"
                            placeholder="E.g., GEC Main Auditorium"
                            value={eventLocationInput}
                            onChange={(e) => setEventLocationInput(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Meeting Type
                          </label>
                          <select
                            value={eventModeInput}
                            onChange={(e) => setEventModeInput(e.target.value as any)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white focus:outline-none transition-all"
                          >
                            <option value="physical">Physical Attendance</option>
                            <option value="virtual">Virtual Streamed</option>
                            <option value="hybrid">Hybrid (Both)</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Speaker / Minister
                          </label>
                          <input
                            type="text"
                            placeholder="E.g., Pastor Abiodun Adebayo"
                            value={eventSpeakerInput}
                            onChange={(e) => setEventSpeakerInput(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                            Banner Image URL
                          </label>
                          <input
                            type="text"
                            placeholder="https://images.unsplash.com/..."
                            value={eventBannerInput}
                            onChange={(e) => setEventBannerInput(e.target.value)}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1.5">
                          Meeting Details / Description
                        </label>
                        <textarea
                          rows={3}
                          placeholder="Enter key topics, seminar outlines, and who should attend."
                          value={eventDescriptionInput}
                          onChange={(e) => setEventDescriptionInput(e.target.value)}
                          className="w-full bg-rich-black/95 border border-midnight-blue focus:border-cci-gold-500 rounded-xl py-3 px-4 text-xs text-white placeholder-medium-gray focus:outline-none transition-all"
                        />
                      </div>

                      <button
                        type="submit"
                        className="py-2.5 px-6 rounded-xl bg-gradient-to-r from-royal-blue to-electric-blue text-xs font-bold uppercase tracking-wider text-white hover:opacity-95 transition-all flex items-center gap-1.5 shadow-md"
                      >
                        <Plus className="h-4 w-4" /> Save Event
                      </button>
                    </form>
                  </div>

                  {/* List of Events */}
                  <div className="bg-charcoal/45 border border-midnight-blue rounded-2xl p-6">
                    <h3 className="font-display font-bold text-lg text-white mb-4">
                      My Church Events Calendar ({eventsList.length})
                    </h3>

                    <div className="space-y-4">
                      {eventsList.map((event) => (
                        <div key={event.id} className="bg-rich-black/50 border border-midnight-blue rounded-2xl p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                          <div className="flex items-start gap-4 overflow-hidden">
                            <img src={event.banner} className="w-24 h-16 rounded-xl object-cover border border-midnight-blue shrink-0" alt={event.title} referrerPolicy="no-referrer" />
                            <div className="overflow-hidden">
                              <h4 className="text-sm font-bold text-white">{event.title}</h4>
                              <p className="text-xs text-slate-400 font-mono mt-0.5">{event.date} • {event.time}</p>
                              <p className="text-[10px] text-cci-gold-400 font-mono uppercase tracking-wider mt-1">{event.location} • {event.mode}</p>
                            </div>
                          </div>
                          <button
                            onClick={() => handleDeleteEvent(event.id)}
                            disabled={deletingEventId === event.id}
                            className="p-2.5 text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-xl border border-midnight-blue/50 transition-all self-end sm:self-auto shrink-0 disabled:opacity-50"
                            title="Delete event"
                          >
                            {deletingEventId === event.id ? (
                              <Loader2 className="h-4 w-4 animate-spin text-red-400" />
                            ) : (
                              <Trash2 className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Branches Management Tab */}
              {activeSubTab === 'branches' && (
                <div className="space-y-6">
                  {/* Status Notifications */}
                  {branchImageError && (
                    <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-2xl text-xs text-red-300 flex flex-col gap-2">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="h-5 w-5 text-red-400 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold font-mono">
                            {branchImageError === 'RLS_STORAGE_ERROR'
                              ? 'Supabase Storage Permission Error (RLS)'
                              : branchImageError === 'RLS_DB_ERROR'
                              ? 'Supabase Database Permission Error (RLS)'
                              : 'Branch Image Upload Error'}
                          </p>
                          <p className="mt-1 text-slate-300 leading-relaxed">
                            {branchImageError === 'RLS_STORAGE_ERROR'
                              ? 'Your Supabase "branch-images" storage bucket requires RLS policies allowing authenticated admin uploads.'
                              : branchImageError === 'RLS_DB_ERROR'
                              ? 'The "branches" database table requires RLS policies allowing authenticated admin upserts.'
                              : branchImageError}
                          </p>
                        </div>
                      </div>

                      {(branchImageError === 'RLS_STORAGE_ERROR' || branchImageError === 'RLS_DB_ERROR') && (
                        <div className="mt-2 bg-rich-black/90 p-3 rounded-xl border border-red-500/20">
                          <div className="flex justify-between items-center mb-1">
                            <span className="text-[10px] font-mono text-amber-400">Required SQL for Supabase Editor:</span>
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(sqlSetupScript);
                                setCopiedBranchSql(true);
                                setTimeout(() => setCopiedBranchSql(false), 2000);
                              }}
                              className="text-[10px] font-mono text-sky-400 hover:text-sky-300 flex items-center gap-1 bg-midnight-blue/50 px-2 py-0.5 rounded cursor-pointer"
                            >
                              <Clipboard className="h-3 w-3" />
                              {copiedBranchSql ? 'Copied!' : 'Copy SQL'}
                            </button>
                          </div>
                          <p className="text-[10px] text-slate-400 font-mono">
                            Please execute the setup SQL in your Supabase dashboard SQL Editor to enable bucket & table permissions.
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {branchImageSuccess && (
                    <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl text-xs text-emerald-300 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                        <span className="font-semibold">{branchImageSuccess}</span>
                      </div>
                      <button
                        onClick={() => setBranchImageSuccess(null)}
                        className="text-slate-400 hover:text-white p-1 rounded-lg"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )}

                  {/* Branch Photo Upload Card */}
                  <div className="bg-charcoal/45 border border-midnight-blue rounded-2xl p-6 sm:p-8">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 border-b border-midnight-blue pb-4">
                      <div className="flex items-center gap-2.5">
                        <Building2 className="h-5 w-5 text-emerald-400" />
                        <div>
                          <h3 className="font-display font-bold text-lg text-white">
                            Upload Branch & Pastor Photo
                          </h3>
                          <p className="text-xs text-slate-400">
                            Upload custom photos to Supabase Storage (<code className="text-amber-400">branch-images</code>) and link them to church branches.
                          </p>
                        </div>
                      </div>
                      <span className="self-start sm:self-auto px-3 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-full text-xs font-mono font-bold">
                        {branchesList.length} Total Branches
                      </span>
                    </div>

                    <form onSubmit={handleUploadBranchImage} className="space-y-6">
                      {/* Step 1: Branch Selector */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-2">
                            Select Church Branch / Cell Location *
                          </label>
                          <select
                            value={selectedBranchId}
                            onChange={(e) => {
                              setSelectedBranchId(e.target.value);
                              setBranchImageError(null);
                              setBranchImageSuccess(null);
                            }}
                            className="w-full bg-rich-black/95 border border-midnight-blue focus:border-emerald-500 rounded-xl py-3 px-4 text-xs text-white focus:outline-none transition-all cursor-pointer font-sans"
                          >
                            {branchesList.map((branch) => (
                              <option key={branch.id} value={branch.id} className="bg-[#0B1120] text-white py-1">
                                {branch.name} — {branch.city} ({branch.residentPastor})
                              </option>
                            ))}
                          </select>

                          {/* Selected Branch Overview Info */}
                          {(() => {
                            const cur = branchesList.find(b => b.id === selectedBranchId) || ministryBranches.find(b => b.id === selectedBranchId);
                            if (!cur) return null;
                            return (
                              <div className="mt-4 p-4 rounded-xl bg-rich-black/60 border border-midnight-blue/70 space-y-2 text-xs">
                                <div className="flex justify-between items-center">
                                  <span className="text-[10px] font-mono text-slate-400 uppercase">Resident Pastor:</span>
                                  <span className="font-bold text-white">{cur.residentPastor}</span>
                                </div>
                                <div className="flex justify-between items-center">
                                  <span className="text-[10px] font-mono text-slate-400 uppercase">Location:</span>
                                  <span className="text-slate-300 font-mono text-[11px]">{cur.city}, {cur.region}</span>
                                </div>
                                <div className="flex justify-between items-start gap-2">
                                  <span className="text-[10px] font-mono text-slate-400 uppercase shrink-0">Address:</span>
                                  <span className="text-slate-400 text-right text-[11px] truncate max-w-[220px]">{cur.address}</span>
                                </div>
                              </div>
                            );
                          })()}
                        </div>

                        {/* Current Photo Preview vs New Preview */}
                        <div>
                          <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-2">
                            Current Active Photo & Live Preview
                          </label>
                          
                          {(() => {
                            const cur = branchesList.find(b => b.id === selectedBranchId) || ministryBranches.find(b => b.id === selectedBranchId);
                            const photoSrc = cur?.imageUrl || cur?.pastorPhoto || '';
                            const isCustomUploaded = photoSrc.includes('/storage/v1/object/public/branch-images/') || photoSrc.includes('branch-images');

                            return (
                              <div className="flex items-center gap-4 p-4 rounded-xl bg-rich-black/60 border border-midnight-blue/70">
                                <div className="relative shrink-0">
                                  <img
                                    src={branchImagePreview || photoSrc}
                                    alt={cur?.residentPastor || 'Branch Pastor'}
                                    referrerPolicy="no-referrer"
                                    className="w-24 h-24 rounded-2xl object-cover border-2 border-emerald-500/40 shadow-md bg-slate-900"
                                  />
                                  {branchImagePreview && (
                                    <span className="absolute -bottom-2 -right-1 px-2 py-0.5 bg-amber-500 text-black text-[9px] font-mono font-bold rounded-full shadow">
                                      New Preview
                                    </span>
                                  )}
                                </div>

                                <div className="flex-1 min-w-0 space-y-1.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className={`px-2 py-0.5 rounded text-[9px] font-mono font-bold tracking-wider uppercase border ${
                                      isCustomUploaded 
                                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                        : 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                                    }`}>
                                      {isCustomUploaded ? 'Supabase Storage' : 'Default Preset'}
                                    </span>
                                  </div>
                                  <h4 className="text-sm font-bold text-white truncate">{cur?.name}</h4>
                                  <p className="text-xs text-slate-400 truncate">{cur?.residentPastor}</p>
                                  
                                  {isCustomUploaded && (
                                    <button
                                      type="button"
                                      onClick={() => handleResetBranchToDefault(selectedBranchId)}
                                      className="text-[10px] text-red-400 hover:text-red-300 underline font-mono cursor-pointer pt-1 block"
                                    >
                                      Revert to default preset
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      {/* Step 2: Choose File Area */}
                      <div>
                        <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-2">
                          Select Image File (JPG, PNG, WebP — Max 5 MB) *
                        </label>

                        <div className="border-2 border-dashed border-midnight-blue hover:border-emerald-500/50 rounded-2xl p-6 text-center bg-rich-black/40 transition-all">
                          <input
                            ref={branchFileInputRef}
                            type="file"
                            accept="image/jpeg,image/jpg,image/png,image/webp"
                            onChange={handleBranchFileSelect}
                            className="hidden"
                            id="branch-image-file-input"
                          />

                          {branchImageFile ? (
                            <div className="flex flex-col items-center justify-center gap-3">
                              <div className="w-12 h-12 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center border border-emerald-500/30">
                                <CheckCircle2 className="h-6 w-6" />
                              </div>
                              <div>
                                <p className="text-xs font-bold text-white font-mono">{branchImageFile.name}</p>
                                <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                                  {(branchImageFile.size / (1024 * 1024)).toFixed(2)} MB • {branchImageFile.type}
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <label
                                  htmlFor="branch-image-file-input"
                                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-mono cursor-pointer transition-all"
                                >
                                  Choose Different File
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setBranchImageFile(null);
                                    setBranchImagePreview(null);
                                    if (branchFileInputRef.current) branchFileInputRef.current.value = '';
                                  }}
                                  className="px-3 py-1.5 bg-red-500/15 text-red-400 hover:bg-red-500/25 rounded-lg text-xs font-mono transition-all"
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          ) : (
                            <label
                              htmlFor="branch-image-file-input"
                              className="flex flex-col items-center justify-center gap-3 cursor-pointer group"
                            >
                              <div className="w-14 h-14 rounded-2xl bg-midnight-blue/50 text-slate-400 group-hover:text-emerald-400 group-hover:bg-emerald-500/10 flex items-center justify-center transition-all border border-midnight-blue">
                                <Upload className="h-6 w-6" />
                              </div>
                              <div>
                                <span className="text-xs font-bold text-white group-hover:text-emerald-400 transition-colors">
                                  Click to browse or choose photo
                                </span>
                                <p className="text-[11px] text-slate-400 mt-1">
                                  High-resolution photo of Pastor or Branch sanctuary (JPG, PNG, WebP)
                                </p>
                              </div>
                            </label>
                          )}
                        </div>
                      </div>

                      {/* Upload Progress Bar */}
                      {uploadingBranchImage && (
                        <div className="space-y-1.5">
                          <div className="flex justify-between text-[11px] font-mono text-slate-300">
                            <span className="flex items-center gap-1.5 text-emerald-400">
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Uploading to Supabase Storage (branch-images)...
                            </span>
                            <span>{branchUploadProgress}%</span>
                          </div>
                          <div className="w-full bg-rich-black rounded-full h-2 overflow-hidden border border-midnight-blue">
                            <div
                              className="bg-gradient-to-r from-emerald-500 to-teal-400 h-full transition-all duration-300"
                              style={{ width: `${branchUploadProgress}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Action Button */}
                      <button
                        type="submit"
                        disabled={uploadingBranchImage || !branchImageFile}
                        className="w-full py-3.5 px-6 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-xs font-bold uppercase tracking-wider text-white transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/30 disabled:opacity-50 cursor-pointer"
                      >
                        {uploadingBranchImage ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Uploading & Updating Branch...</span>
                          </>
                        ) : (
                          <>
                            <Upload className="h-4 w-4" />
                            <span>Upload & Set Branch Image</span>
                          </>
                        )}
                      </button>
                    </form>
                  </div>

                  {/* All Branches Visual Directory */}
                  <div className="bg-charcoal/45 border border-midnight-blue rounded-2xl p-6">
                    <div className="flex items-center justify-between gap-4 mb-4 pb-3 border-b border-midnight-blue">
                      <div>
                        <h3 className="font-display font-bold text-lg text-white">
                          Branches & Cell Locations Directory ({branchesList.length})
                        </h3>
                        <p className="text-xs text-slate-400">
                          Click on any branch card to select it for image updating.
                        </p>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400">
                        Live Preview Sync Active
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {branchesList.map((branch) => {
                        const isSelected = branch.id === selectedBranchId;
                        const photo = branch.imageUrl || branch.pastorPhoto;
                        const isCustom = photo.includes('/storage/v1/object/public/branch-images/') || photo.includes('branch-images');

                        return (
                          <div
                            key={branch.id}
                            onClick={() => {
                              setSelectedBranchId(branch.id);
                              setBranchImageError(null);
                              setBranchImageSuccess(null);
                            }}
                            className={`p-4 rounded-2xl border transition-all cursor-pointer flex gap-3.5 items-start ${
                              isSelected
                                ? 'bg-[#152238] border-emerald-500 shadow-lg shadow-emerald-950/40 ring-1 ring-emerald-500'
                                : 'bg-rich-black/50 border-midnight-blue hover:border-slate-600 hover:bg-rich-black/80'
                            }`}
                          >
                            <img
                              src={photo}
                              alt={branch.residentPastor}
                              referrerPolicy="no-referrer"
                              className="w-16 h-16 rounded-xl object-cover border border-midnight-blue shrink-0 shadow bg-slate-900"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className={`text-[8px] font-mono uppercase px-1.5 py-0.5 rounded font-bold ${
                                  isCustom
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                                    : 'bg-slate-800 text-slate-300 border border-slate-700'
                                }`}>
                                  {isCustom ? 'Uploaded Image' : 'Preset'}
                                </span>
                                <span className="text-[9px] font-mono text-slate-400">
                                  {branch.city}
                                </span>
                              </div>
                              <h4 className="text-xs font-bold text-white truncate mt-1">{branch.name}</h4>
                              <p className="text-[11px] text-slate-300 truncate mt-0.5">{branch.residentPastor}</p>
                              <p className="text-[10px] text-slate-400 font-mono truncate mt-1">{branch.contactPhone}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Event Registrations & Data Boards Tab */}
              {activeSubTab === 'registrations' && (
                <div className="space-y-6">
                  {/* KPI Data Boards */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-[#1C1D21] border border-[#2D2A26] p-5 rounded-2xl shadow-lg relative overflow-hidden group">
                      <div className="absolute top-0 right-0 w-24 h-24 bg-[#C28B57]/10 rounded-full blur-2xl group-hover:bg-[#C28B57]/20 transition-all" />
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold">Total Registered</span>
                        <div className="p-2 rounded-xl bg-[#A36B3B]/15 text-[#C28B57] border border-[#C28B57]/30">
                          <Users className="h-4 w-4" />
                        </div>
                      </div>
                      <div className="text-2xl font-bold font-cinzel text-white mt-2">
                        {registrations.length}
                      </div>
                      <div className="flex items-center gap-1.5 text-[10px] font-sans text-emerald-400 mt-2 font-medium">
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        <span>Live Supabase Database Sync</span>
                      </div>
                    </div>

                    <div className="bg-[#1C1D21] border border-[#2D2A26] p-5 rounded-2xl shadow-lg relative overflow-hidden group">
                      <div className="absolute top-0 right-0 w-24 h-24 bg-[#E6C35C]/10 rounded-full blur-2xl group-hover:bg-[#E6C35C]/20 transition-all" />
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold">Physical In-Person</span>
                        <div className="p-2 rounded-xl bg-[#E6C35C]/15 text-[#E6C35C] border border-[#E6C35C]/30">
                          <MapPin className="h-4 w-4" />
                        </div>
                      </div>
                      <div className="text-2xl font-bold font-cinzel text-[#E6C35C] mt-2">
                        {registrations.filter(r => (r.address && !r.address.toLowerCase().includes('online')) || (r.eventLocation && !r.eventLocation.toLowerCase().includes('online'))).length}
                      </div>
                      <div className="text-[10px] font-sans text-[#8A8E96] mt-2">
                        {registrations.length > 0 
                          ? `${Math.round((registrations.filter(r => (r.address && !r.address.toLowerCase().includes('online')) || (r.eventLocation && !r.eventLocation.toLowerCase().includes('online'))).length / registrations.length) * 100)}% of total attendees`
                          : '0% attending in person'}
                      </div>
                    </div>

                    <div className="bg-[#1C1D21] border border-[#2D2A26] p-5 rounded-2xl shadow-lg relative overflow-hidden group">
                      <div className="absolute top-0 right-0 w-24 h-24 bg-[#A36B3B]/10 rounded-full blur-2xl group-hover:bg-[#A36B3B]/20 transition-all" />
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold">Online Streamers</span>
                        <div className="p-2 rounded-xl bg-[#A36B3B]/15 text-[#C28B57] border border-[#C28B57]/30">
                          <Radio className="h-4 w-4" />
                        </div>
                      </div>
                      <div className="text-2xl font-bold font-cinzel text-[#D5C9B8] mt-2">
                        {registrations.filter(r => (r.address && r.address.toLowerCase().includes('online')) || (r.eventLocation && r.eventLocation.toLowerCase().includes('online'))).length}
                      </div>
                      <div className="text-[10px] font-sans text-[#8A8E96] mt-2">
                        Virtual Zoom & YouTube linkers
                      </div>
                    </div>

                    <div className="bg-[#1C1D21] border border-[#2D2A26] p-5 rounded-2xl shadow-lg relative overflow-hidden group">
                      <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/10 rounded-full blur-2xl group-hover:bg-emerald-500/20 transition-all" />
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold">Active Branches</span>
                        <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                          <CheckCircle2 className="h-4 w-4" />
                        </div>
                      </div>
                      <div className="text-2xl font-bold font-cinzel text-emerald-400 mt-2">
                        {new Set(registrations.map(r => r.userBranch || 'Lekki HQ')).size}
                      </div>
                      <div className="text-[10px] font-sans text-[#8A8E96] mt-2">
                        Spread across regional centers
                      </div>
                    </div>
                  </div>

                  {/* Tab header controls & Export Buttons */}
                  <div className="bg-[#1C1D21] border border-[#2D2A26] rounded-2xl p-6">
                    <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 mb-6 border-b border-[#2D2A26] pb-4">
                      <div>
                        <h4 className="font-cinzel font-bold text-base text-white flex items-center gap-2">
                          <Users className="h-5 w-5 text-[#C28B57]" />
                          <span>Edifice Conference & Event Data Boards</span>
                          <span className="px-2.5 py-0.5 rounded-full bg-[#A36B3B]/15 text-[#E6C35C] border border-[#C28B57]/30 text-[10px] font-sans font-bold">
                            {registrations.length} Records
                          </span>
                        </h4>
                        <p className="text-xs font-sans text-[#D5C9B8] mt-1">
                          Export complete multi-tab workbooks to Excel (.xlsx) and manage attendee check-in statuses.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
                        {/* View Switcher: Table vs Charts */}
                        <div className="flex items-center bg-[#141416] border border-[#2D2A26] rounded-xl p-1 text-xs">
                          <button
                            onClick={() => setRegViewMode('table')}
                            className={`px-3 py-1.5 rounded-lg font-sans text-xs flex items-center gap-1.5 transition-all cursor-pointer ${
                              regViewMode === 'table'
                                ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white font-bold shadow'
                                : 'text-[#8A8E96] hover:text-white'
                            }`}
                          >
                            <Users className="h-3.5 w-3.5" />
                            <span>Attendee Table</span>
                          </button>
                          <button
                            onClick={() => setRegViewMode('charts')}
                            className={`px-3 py-1.5 rounded-lg font-sans text-xs flex items-center gap-1.5 transition-all cursor-pointer ${
                              regViewMode === 'charts'
                                ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white font-bold shadow'
                                : 'text-[#8A8E96] hover:text-white'
                            }`}
                          >
                            <BarChart3 className="h-3.5 w-3.5 text-[#E6C35C]" />
                            <span>Data Charts</span>
                          </button>
                        </div>

                        {/* Export to Excel (.xlsx) Button */}
                        <button
                          onClick={handleExportMeetingRegistrationsExcel}
                          disabled={exportingExcel}
                          className="px-3.5 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white border border-emerald-400/30 text-xs font-sans font-bold rounded-xl flex items-center gap-2 transition-all shadow-md disabled:opacity-50 cursor-pointer"
                          title="Generate complete Excel workbook with Master List, Branch Breakdown, and KPI Data Boards"
                        >
                          {exportingExcel ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                              <span>GENERATING EXCEL...</span>
                            </>
                          ) : (
                            <>
                              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-200" />
                              <span>EXPORT EXCEL (.XLSX)</span>
                            </>
                          )}
                        </button>

                        {/* Export CSV Button */}
                        <button
                          onClick={handleExportMeetingRegistrationsCSV}
                          disabled={exportingCsv}
                          className="px-3 py-2 bg-[#222326] hover:bg-[#2D2A26] text-[#D5C9B8] hover:text-white border border-[#2D2A26] text-xs font-sans font-semibold rounded-xl flex items-center gap-1.5 transition-all shadow disabled:opacity-50 cursor-pointer"
                          title="Download as CSV text file"
                        >
                          {exportingCsv ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D5C9B8]" />
                          ) : (
                            <Download className="h-3.5 w-3.5 text-[#C28B57]" />
                          )}
                          <span>CSV</span>
                        </button>
                      </div>
                    </div>

                    {regViewMode === 'charts' ? (
                      <AdminAnalyticsDashboard
                        registrations={registrations}
                        rawMeetingRegistrations={rawMeetingRegistrations}
                        loading={dataLoading}
                        onRefresh={fetchDashboardData}
                        onExportCsv={handleExportMeetingRegistrationsCSV}
                        exportingCsv={exportingCsv}
                      />
                    ) : (
                      <>
                        {/* Filter Bar */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 mb-5 p-3 rounded-xl bg-[#141416] border border-[#2D2A26]">
                          <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8A8E96]" />
                            <input
                              type="text"
                              placeholder="Search attendee name, email..."
                              value={searchTerm}
                              onChange={(e) => setSearchTerm(e.target.value)}
                              className="w-full bg-[#1C1D21] border border-[#332F2A] rounded-lg py-2 pl-9 pr-3 text-xs font-sans text-white placeholder-[#8A8E96] focus:outline-none focus:border-[#C28B57]"
                            />
                          </div>

                          <div>
                            <select
                              value={regBranchFilter}
                              onChange={(e) => setRegBranchFilter(e.target.value)}
                              className="w-full bg-[#1C1D21] border border-[#332F2A] rounded-lg py-2 px-3 text-xs font-sans text-white focus:outline-none focus:border-[#C28B57]"
                            >
                              <option value="ALL">All Branches</option>
                              {Array.from(new Set(registrations.map(r => r.userBranch || 'Lekki HQ'))).map(branch => (
                                <option key={branch} value={branch}>{branch}</option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <select
                              value={regModeFilter}
                              onChange={(e) => setRegModeFilter(e.target.value)}
                              className="w-full bg-[#1C1D21] border border-[#332F2A] rounded-lg py-2 px-3 text-xs font-sans text-white focus:outline-none focus:border-[#C28B57]"
                            >
                              <option value="ALL">All Modes (Physical & Virtual)</option>
                              <option value="PHYSICAL">Physical In-Person Only</option>
                              <option value="VIRTUAL">Virtual Online Streamers</option>
                            </select>
                          </div>

                          <div className="flex items-center justify-between">
                            <span className="text-xs font-sans text-[#8A8E96]">
                              Showing {
                                registrations
                                  .filter(r => {
                                    const matchesSearch = (r.firstName || '').toLowerCase().includes(searchTerm.toLowerCase()) || 
                                      (r.surname || '').toLowerCase().includes(searchTerm.toLowerCase()) || 
                                      (r.userEmail || '').toLowerCase().includes(searchTerm.toLowerCase()) || 
                                      (r.userBranch || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                                      (r.userPhone || '').toLowerCase().includes(searchTerm.toLowerCase());
                                    const matchesBranch = regBranchFilter === 'ALL' || (r.userBranch || 'Lekki HQ') === regBranchFilter;
                                    const isOnline = (r.address && r.address.toLowerCase().includes('online')) || (r.eventLocation && r.eventLocation.toLowerCase().includes('online'));
                                    const matchesMode = regModeFilter === 'ALL' || (regModeFilter === 'VIRTUAL' ? isOnline : !isOnline);
                                    return matchesSearch && matchesBranch && matchesMode;
                                  }).length
                              } of {registrations.length}
                            </span>
                            {(searchTerm || regBranchFilter !== 'ALL' || regModeFilter !== 'ALL') && (
                              <button
                                onClick={() => {
                                  setSearchTerm('');
                                  setRegBranchFilter('ALL');
                                  setRegModeFilter('ALL');
                                }}
                                className="text-xs font-sans font-semibold text-[#C28B57] hover:text-[#E6C35C] cursor-pointer"
                              >
                                Reset
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Attendee Table */}
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs text-[#D5C9B8]">
                            <thead className="text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold border-b border-[#2D2A26]">
                              <tr>
                                <th className="py-3 px-4">Attendee</th>
                                <th className="py-3 px-4">Contact Info</th>
                                <th className="py-3 px-4">Branch & Mode</th>
                                <th className="py-3 px-4">Check-In Status</th>
                                <th className="py-3 px-4 text-right">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#2D2A26]/60">
                              {registrations
                                .filter(r => {
                                  const matchesSearch = (r.firstName || '').toLowerCase().includes(searchTerm.toLowerCase()) || 
                                    (r.surname || '').toLowerCase().includes(searchTerm.toLowerCase()) || 
                                    (r.userEmail || '').toLowerCase().includes(searchTerm.toLowerCase()) || 
                                    (r.userBranch || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                                    (r.userPhone || '').toLowerCase().includes(searchTerm.toLowerCase());
                                  const matchesBranch = regBranchFilter === 'ALL' || (r.userBranch || 'Lekki HQ') === regBranchFilter;
                                  const isOnline = (r.address && r.address.toLowerCase().includes('online')) || (r.eventLocation && r.eventLocation.toLowerCase().includes('online'));
                                  const matchesMode = regModeFilter === 'ALL' || (regModeFilter === 'VIRTUAL' ? isOnline : !isOnline);
                                  return matchesSearch && matchesBranch && matchesMode;
                                })
                                .map((r) => {
                                  const currentStatus = regStatusMap[r.id] || 'Confirmed';
                                  const isOnline = (r.address && r.address.toLowerCase().includes('online')) || (r.eventLocation && r.eventLocation.toLowerCase().includes('online'));
                                  return (
                                    <tr key={r.id} className="hover:bg-[#222326]/60 transition-all group">
                                      <td className="py-3.5 px-4">
                                        <div className="flex items-center gap-3">
                                          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#A36B3B] to-[#C28B57] text-white font-bold text-xs flex items-center justify-center shrink-0 border border-white/10 shadow">
                                            {(r.firstName?.[0] || 'A').toUpperCase()}{(r.surname?.[0] || 'T').toUpperCase()}
                                          </div>
                                          <div>
                                            <div className="font-semibold text-white group-hover:text-[#E6C35C] transition-colors font-sans">
                                              {r.surname} {r.firstName}
                                            </div>
                                            <div className="text-[10px] font-sans text-[#8A8E96]">
                                              {r.age || 'Adult'} • {r.gender || 'Member'}
                                            </div>
                                          </div>
                                        </div>
                                      </td>
                                      <td className="py-3.5 px-4 font-sans">
                                        <div className="text-[#D5C9B8] select-all">{r.userEmail}</div>
                                        <div className="text-[11px] font-sans text-[#8A8E96]">{r.userPhone || 'N/A'}</div>
                                      </td>
                                      <td className="py-3.5 px-4">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                          <span className="bg-[#A36B3B]/15 text-[#E6C35C] border border-[#C28B57]/30 px-2 py-0.5 rounded text-[10px] font-sans uppercase font-bold">
                                            {r.userBranch || 'Lekki HQ'}
                                          </span>
                                          <span className={`px-2 py-0.5 rounded text-[9px] font-sans uppercase font-semibold ${
                                            isOnline 
                                              ? 'bg-[#A36B3B]/20 text-[#D5C9B8] border border-[#C28B57]/30' 
                                              : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                          }`}>
                                            {isOnline ? 'Virtual' : 'Physical'}
                                          </span>
                                        </div>
                                      </td>
                                      <td className="py-3.5 px-4">
                                        <select
                                          value={currentStatus}
                                          onChange={(e) => handleStatusChange(r.id, e.target.value)}
                                          className={`text-[10px] font-sans font-bold rounded-lg px-2.5 py-1 border transition-all cursor-pointer ${
                                            currentStatus === 'Checked-In'
                                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                              : currentStatus === 'Follow-Up'
                                              ? 'bg-[#E6C35C]/15 text-[#E6C35C] border-[#E6C35C]/30'
                                              : 'bg-[#A36B3B]/15 text-[#C28B57] border-[#C28B57]/30'
                                          }`}
                                        >
                                          <option value="Confirmed" className="bg-[#1C1D21] text-white">Confirmed</option>
                                          <option value="Checked-In" className="bg-[#1C1D21] text-white">Checked-In</option>
                                          <option value="Follow-Up" className="bg-[#1C1D21] text-white">Follow-Up</option>
                                        </select>
                                      </td>
                                      <td className="py-3.5 px-4 text-right">
                                        <div className="flex items-center justify-end gap-1.5">
                                          <button
                                            onClick={() => setSelectedRegAttendee(r)}
                                            className="px-2.5 py-1 text-xs font-sans font-semibold text-[#C28B57] bg-[#A36B3B]/10 hover:bg-[#A36B3B]/20 border border-[#C28B57]/30 rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                                            title="View full attendee dossier"
                                          >
                                            <Eye className="h-3.5 w-3.5" />
                                            <span>Details</span>
                                          </button>
                                          <button
                                            onClick={() => handleDeleteReg(r.id)}
                                            disabled={deletingRegId === r.id}
                                            className="p-1.5 text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 rounded-lg transition-all disabled:opacity-50 cursor-pointer"
                                            title="Delete registration"
                                          >
                                            {deletingRegId === r.id ? (
                                              <Loader2 className="h-3.5 w-3.5 animate-spin text-red-400" />
                                            ) : (
                                              <Trash2 className="h-3.5 w-3.5" />
                                            )}
                                          </button>
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              {registrations.length === 0 && (
                                <tr>
                                  <td colSpan={5} className="py-12 text-center text-[#8A8E96] font-sans">
                                    No registrations collected yet.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Attendee Dossier Modal */}
                  {selectedRegAttendee && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
                      <div className="bg-[#1C1D21] border border-[#2D2A26] rounded-3xl p-6 sm:p-8 max-w-lg w-full shadow-2xl relative">
                        <div className="flex items-center justify-between pb-4 border-b border-[#2D2A26]">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#A36B3B] to-[#C28B57] text-white font-bold text-base flex items-center justify-center">
                              {(selectedRegAttendee.firstName?.[0] || 'A').toUpperCase()}
                            </div>
                            <div>
                              <h3 className="text-base font-bold text-white font-cinzel">
                                {selectedRegAttendee.surname} {selectedRegAttendee.firstName}
                              </h3>
                              <p className="text-xs font-sans text-[#C28B57] font-semibold">Registration Dossier</p>
                            </div>
                          </div>
                          <button
                            onClick={() => setSelectedRegAttendee(null)}
                            className="p-2 rounded-xl text-[#8A8E96] hover:text-white hover:bg-[#222326] transition-all cursor-pointer"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="space-y-4 my-5 text-xs text-[#D5C9B8]">
                          <div className="grid grid-cols-2 gap-3 p-3 rounded-2xl bg-[#141416] border border-[#2D2A26]">
                            <div>
                              <span className="text-[10px] font-sans uppercase text-[#8A8E96] font-semibold block">Email</span>
                              <span className="text-white font-medium break-all">{selectedRegAttendee.userEmail}</span>
                            </div>
                            <div>
                              <span className="text-[10px] font-sans uppercase text-[#8A8E96] font-semibold block">Phone</span>
                              <span className="text-white font-sans">{selectedRegAttendee.userPhone || 'N/A'}</span>
                            </div>
                            <div>
                              <span className="text-[10px] font-sans uppercase text-[#8A8E96] font-semibold block">Nearest Branch</span>
                              <span className="text-[#E6C35C] font-bold">{selectedRegAttendee.userBranch || 'Lekki HQ'}</span>
                            </div>
                            <div>
                              <span className="text-[10px] font-sans uppercase text-[#8A8E96] font-semibold block">Age / Gender</span>
                              <span className="text-white">{selectedRegAttendee.age || 'N/A'} • {selectedRegAttendee.gender || 'N/A'}</span>
                            </div>
                          </div>

                          <div className="p-3 rounded-2xl bg-[#141416] border border-[#2D2A26]">
                            <span className="text-[10px] font-sans uppercase text-[#8A8E96] font-semibold block mb-1">Residential Address</span>
                            <p className="text-[#D5C9B8]">{selectedRegAttendee.address || selectedRegAttendee.eventLocation || 'Online Virtual Attendee'}</p>
                          </div>

                          {(selectedRegAttendee.expecations_prayer_request || selectedRegAttendee.expectations) && (
                            <div className="p-3 rounded-2xl bg-[#A36B3B]/10 border border-[#C28B57]/20">
                              <span className="text-[10px] font-sans uppercase text-[#C28B57] block mb-1 font-bold">Expectations & Prayer Requests</span>
                              <p className="text-[#D5C9B8] italic leading-relaxed">
                                "{selectedRegAttendee.expecations_prayer_request || selectedRegAttendee.expectations}"
                              </p>
                            </div>
                          )}

                          <div className="flex items-center justify-between text-xs font-sans text-[#8A8E96] pt-2 border-t border-[#2D2A26]">
                            <span>How heard: {selectedRegAttendee.how_you_heard || selectedRegAttendee.howHeard || 'Member Invitation'}</span>
                            <span>Date: {selectedRegAttendee.created_at || selectedRegAttendee.registrationDate || 'Recent'}</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-2">
                          <a
                            href={`mailto:${selectedRegAttendee.userEmail}?subject=God's Edifice Church Conference Confirmation`}
                            className="px-4 py-2 rounded-xl bg-[#222326] hover:bg-[#2D2A26] border border-[#2D2A26] text-white font-sans text-xs font-semibold flex items-center gap-1.5 transition-all"
                          >
                            <Mail className="h-3.5 w-3.5 text-[#C28B57]" />
                            <span>Email Attendee</span>
                          </a>
                          <button
                            onClick={() => setSelectedRegAttendee(null)}
                            className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#A36B3B] to-[#C28B57] hover:from-[#8D5A30] hover:to-[#A36B3B] text-white font-bold font-sans text-xs transition-all cursor-pointer shadow-md"
                          >
                            Close
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Subscribers Tab */}
              {activeSubTab === 'subscribers' && (
                <div className="bg-[#1C1D21] border border-[#2D2A26] rounded-2xl p-6">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6 border-b border-[#2D2A26] pb-4">
                    <div>
                      <h4 className="font-cinzel font-bold text-base text-white">
                        Newsletter Subscribers ({subscribers.length})
                      </h4>
                      <p className="text-xs font-sans text-[#D5C9B8] mt-1">
                        Believers subscribed to receive spiritual resources.
                      </p>
                    </div>
                    <div className="relative w-full sm:w-64">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8A8E96]" />
                      <input
                        type="text"
                        placeholder="Search emails..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full bg-[#141416] border border-[#332F2A] rounded-xl py-2 pl-9 pr-4 text-xs font-sans text-white focus:outline-none focus:border-[#C28B57]"
                      />
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-[#D5C9B8]">
                      <thead className="text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold border-b border-[#2D2A26]">
                        <tr>
                          <th className="py-3 px-4">Subscriber Email</th>
                          <th className="py-3 px-4">Subscribed At</th>
                          <th className="py-3 px-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2D2A26]/60">
                        {subscribers
                          .filter(s => s.email.toLowerCase().includes(searchTerm.toLowerCase()))
                          .map((s) => (
                            <tr key={s.id} className="hover:bg-[#222326]/60 transition-all">
                              <td className="py-3.5 px-4 font-semibold text-white select-all font-sans">
                                {s.email}
                              </td>
                              <td className="py-3.5 px-4 font-sans text-[#8A8E96] text-xs">
                                {new Date(s.subscribedAt).toLocaleString()}
                              </td>
                              <td className="py-3.5 px-4 text-right">
                                <button
                                  onClick={() => handleDeleteSub(s.id)}
                                  disabled={deletingSubId === s.id}
                                  className="p-1.5 text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 rounded-lg transition-all disabled:opacity-50 cursor-pointer"
                                  title="Delete subscriber"
                                >
                                  {deletingSubId === s.id ? (
                                    <Loader2 className="h-4 w-4 animate-spin text-red-400" />
                                  ) : (
                                    <Trash2 className="h-4 w-4" />
                                  )}
                                </button>
                              </td>
                            </tr>
                          ))}
                        {subscribers.length === 0 && (
                          <tr>
                            <td colSpan={3} className="py-10 text-center text-[#8A8E96] font-sans">
                              No subscribers found.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Hero Images Management Tab */}
              {activeSubTab === 'hero' && (
                <div className="space-y-8" id="hero-images-management-root">
                  {/* KPI Overview Cards */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-[#1C1D21] border border-[#2D2A26] p-5 rounded-2xl shadow-lg relative overflow-hidden group">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold">Total Hero Photos</span>
                        <div className="p-2 rounded-xl bg-[#A36B3B]/15 text-[#C28B57] border border-[#C28B57]/30">
                          <ImageIcon className="h-4 w-4" />
                        </div>
                      </div>
                      <div className="text-2xl font-bold font-cinzel text-white mt-2">
                        {heroImagesList.length}
                      </div>
                      <div className="text-xs font-sans text-[#8A8E96] mt-2 flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#E6C35C]" />
                        <span>Section-Isolated Collections</span>
                      </div>
                    </div>

                    <div className="bg-[#1C1D21] border border-[#2D2A26] p-5 rounded-2xl shadow-lg relative overflow-hidden group">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold">Home Hero Carousel</span>
                        <div className="p-2 rounded-xl bg-[#A36B3B]/15 text-[#E6C35C] border border-[#C28B57]/30">
                          <Building2 className="h-4 w-4" />
                        </div>
                      </div>
                      <div className="text-2xl font-bold font-cinzel text-[#E6C35C] mt-2">
                        {heroImagesList.filter(i => i.section === 'home').length}
                      </div>
                      <div className="text-xs font-sans text-[#8A8E96] mt-2">
                        Rotating Home Worship Carousel
                      </div>
                    </div>

                    <div className="bg-[#1C1D21] border border-[#2D2A26] p-5 rounded-2xl shadow-lg relative overflow-hidden group">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold">Who We Are Hero</span>
                        <div className="p-2 rounded-xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                          <Users className="h-4 w-4" />
                        </div>
                      </div>
                      <div className="text-2xl font-bold font-cinzel text-emerald-400 mt-2">
                        {heroImagesList.filter(i => i.section === 'who_we_are').length}
                      </div>
                      <div className="text-xs font-sans text-[#8A8E96] mt-2">
                        About Us Header Banner (group 1.jpg)
                      </div>
                    </div>
                  </div>

                  {/* Upload New Hero Image Box */}
                  <div className="bg-[#1C1D21] border border-[#2D2A26] rounded-2xl p-6 sm:p-8">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-5 mb-6 border-b border-[#2D2A26]">
                      <div>
                        <h3 className="font-cinzel font-bold text-lg text-white flex items-center gap-2">
                          <Upload className="h-5 w-5 text-[#C28B57]" />
                          <span>Upload & Categorize Hero Image</span>
                        </h3>
                        <p className="text-xs font-sans text-[#D5C9B8] mt-1">
                          Explicitly specify whether the photo belongs to the <strong>Home Hero</strong> or <strong>Who We Are Hero</strong>.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleSyncSeedHeroToSupabase}
                        disabled={seedingHero}
                        className="self-start sm:self-auto px-4 py-2 rounded-xl bg-[#222326] hover:bg-[#2D2A26] border border-[#C28B57]/30 text-xs font-sans font-semibold text-[#E6C35C] flex items-center gap-2 cursor-pointer disabled:opacity-50 transition-all shadow"
                        title="Sync all current hero images into Supabase database table"
                      >
                        {seedingHero ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                        <span>Sync Catalog to Supabase</span>
                      </button>
                    </div>

                    <form onSubmit={handleUploadHeroImage} className="space-y-6">
                      {/* Explicit Section Radio Cards */}
                      <div>
                        <label className="block text-[11px] font-sans uppercase tracking-wider text-[#D5C9B8] font-semibold mb-3">
                          Select Target Hero Section (Strict Separation) *
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <label
                            onClick={() => setUploadHeroSection('home')}
                            className={`p-4 rounded-2xl border-2 transition-all cursor-pointer flex items-start gap-3.5 ${
                              uploadHeroSection === 'home'
                                ? 'bg-[#A36B3B]/15 border-[#C28B57] text-white shadow-lg'
                                : 'bg-[#141416] border-[#2D2A26] text-[#8A8E96] hover:border-[#3D3A36]'
                            }`}
                          >
                            <input
                              type="radio"
                              name="hero-section-choice"
                              value="home"
                              checked={uploadHeroSection === 'home'}
                              onChange={() => setUploadHeroSection('home')}
                              className="sr-only"
                            />
                            <div className={`p-2.5 rounded-xl shrink-0 ${uploadHeroSection === 'home' ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white' : 'bg-[#222326] text-[#8A8E96]'}`}>
                              <Building2 className="h-5 w-5" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <h4 className="text-sm font-bold text-white font-cinzel">Home Hero Section</h4>
                                {uploadHeroSection === 'home' && (
                                  <span className="px-2 py-0.5 rounded text-[9px] font-sans font-bold bg-[#A36B3B]/20 text-[#E6C35C] border border-[#C28B57]/30">
                                    Selected
                                  </span>
                                )}
                              </div>
                              <p className="text-xs font-sans text-[#D5C9B8] mt-1 leading-relaxed">
                                Used exclusively in the Homepage worship carousel. Will NEVER appear on the Who We Are page.
                              </p>
                            </div>
                          </label>

                          <label
                            onClick={() => setUploadHeroSection('who_we_are')}
                            className={`p-4 rounded-2xl border-2 transition-all cursor-pointer flex items-start gap-3.5 ${
                              uploadHeroSection === 'who_we_are'
                                ? 'bg-emerald-500/15 border-emerald-400 text-white shadow-lg'
                                : 'bg-[#141416] border-[#2D2A26] text-[#8A8E96] hover:border-[#3D3A36]'
                            }`}
                          >
                            <input
                              type="radio"
                              name="hero-section-choice"
                              value="who_we_are"
                              checked={uploadHeroSection === 'who_we_are'}
                              onChange={() => setUploadHeroSection('who_we_are')}
                              className="sr-only"
                            />
                            <div className={`p-2.5 rounded-xl shrink-0 ${uploadHeroSection === 'who_we_are' ? 'bg-emerald-500 text-white' : 'bg-[#222326] text-[#8A8E96]'}`}>
                              <Users className="h-5 w-5" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <h4 className="text-sm font-bold text-white font-cinzel">Who We Are Hero Section</h4>
                                {uploadHeroSection === 'who_we_are' && (
                                  <span className="px-2 py-0.5 rounded text-[9px] font-sans font-bold bg-emerald-400/20 text-emerald-300 border border-emerald-400/30">
                                    Selected
                                  </span>
                                )}
                              </div>
                              <p className="text-xs font-sans text-[#D5C9B8] mt-1 leading-relaxed">
                                Used exclusively in the About Us / Who We Are editorial header (e.g. church group photos). Will NEVER appear on Home.
                              </p>
                            </div>
                          </label>
                        </div>
                      </div>

                      {/* File selector & preview */}
                      <div>
                        <label className="block text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold mb-2">
                          Select Image File (JPG, PNG, WebP — Max 10 MB) *
                        </label>
                        <div className="border-2 border-dashed border-[#2D2A26] hover:border-[#C28B57]/50 rounded-2xl p-6 text-center bg-[#141416] transition-all">
                          <input
                            ref={heroFileInputRef}
                            type="file"
                            accept="image/jpeg,image/jpg,image/png,image/webp"
                            onChange={handleHeroFileSelect}
                            className="hidden"
                            id="hero-file-upload-input"
                          />

                          {uploadHeroFile ? (
                            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                              {uploadHeroPreview && (
                                <img
                                  src={uploadHeroPreview}
                                  alt="Preview"
                                  className="w-24 h-24 object-cover rounded-xl border border-[#C28B57]/40 shadow-md"
                                />
                              )}
                              <div className="text-left">
                                <p className="text-xs font-bold text-white font-sans">{uploadHeroFile.name}</p>
                                <p className="text-[10px] text-[#8A8E96] font-sans mt-0.5">
                                  {(uploadHeroFile.size / (1024 * 1024)).toFixed(2)} MB • {uploadHeroFile.type}
                                </p>
                                <div className="flex items-center gap-2 mt-2">
                                  <label
                                    htmlFor="hero-file-upload-input"
                                    className="px-3 py-1 bg-[#222326] hover:bg-[#2D2A26] text-white rounded-lg text-xs font-sans font-semibold cursor-pointer transition-all border border-[#2D2A26]"
                                  >
                                    Change File
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUploadHeroFile(null);
                                      setUploadHeroPreview(null);
                                      if (heroFileInputRef.current) heroFileInputRef.current.value = '';
                                    }}
                                    className="px-3 py-1 bg-red-500/15 text-red-400 hover:bg-red-500/25 rounded-lg text-xs font-sans transition-all cursor-pointer border border-red-500/20"
                                  >
                                    Remove
                                  </button>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-3">
                              <div className="w-12 h-12 rounded-2xl bg-[#222326] text-[#C28B57] flex items-center justify-center mx-auto border border-[#2D2A26]">
                                <ImageIcon className="h-6 w-6" />
                              </div>
                              <div>
                                <p className="text-xs font-bold text-[#D5C9B8]">
                                  Drag and drop your hero photo here, or browse
                                </p>
                                <p className="text-[11px] text-[#8A8E96] mt-0.5 font-sans">
                                  High-resolution horizontal images recommended (1920x1080 or larger)
                                </p>
                              </div>
                              <label
                                htmlFor="hero-file-upload-input"
                                className="inline-block px-4 py-2 bg-gradient-to-r from-[#A36B3B] to-[#C28B57] hover:from-[#8D5A30] hover:to-[#A36B3B] text-white font-sans font-bold rounded-xl text-xs cursor-pointer transition-all shadow-md"
                              >
                                Browse Local Files
                              </label>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Metadata Details */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold mb-1.5">
                            Photo Title / Caption
                          </label>
                          <input
                            type="text"
                            value={uploadHeroTitle}
                            onChange={(e) => setUploadHeroTitle(e.target.value)}
                            placeholder={uploadHeroSection === 'home' ? "e.g. God's Edifice Church Worship Atmosphere" : "e.g. God's Edifice Church Family Gathering"}
                            className="w-full bg-[#141416] border border-[#332F2A] focus:border-[#C28B57] rounded-xl py-3 px-4 text-xs font-sans text-white placeholder-[#8A8E96] focus:outline-none transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold mb-1.5">
                            Alt Text / Accessibility Label
                          </label>
                          <input
                            type="text"
                            value={uploadHeroAlt}
                            onChange={(e) => setUploadHeroAlt(e.target.value)}
                            placeholder="Descriptive text for screen readers"
                            className="w-full bg-[#141416] border border-[#332F2A] focus:border-[#C28B57] rounded-xl py-3 px-4 text-xs font-sans text-white placeholder-[#8A8E96] focus:outline-none transition-all"
                          />
                        </div>
                      </div>

                      {/* Feedback Alerts */}
                      {heroError && (
                        <div className="p-4 bg-red-500/10 border border-red-500/30 rounded-xl flex items-start gap-2 text-xs text-red-400 font-sans">
                          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>{heroError}</span>
                        </div>
                      )}

                      {heroSuccess && (
                        <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-xl flex items-start gap-2 text-xs text-emerald-400 font-sans">
                          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                          <span>{heroSuccess}</span>
                        </div>
                      )}

                      {/* Progress Bar */}
                      {uploadingHero && (
                        <div className="space-y-1.5">
                          <div className="flex justify-between text-xs font-sans text-[#E6C35C]">
                            <span>Uploading to Supabase Storage and recording category...</span>
                            <span>{uploadHeroProgress}%</span>
                          </div>
                          <div className="w-full h-2 bg-[#141416] rounded-full overflow-hidden border border-[#2D2A26]">
                            <div
                              className="h-full bg-gradient-to-r from-[#A36B3B] to-[#E6C35C] transition-all duration-300 rounded-full"
                              style={{ width: `${uploadHeroProgress}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={uploadingHero || !uploadHeroFile}
                        className="py-3 px-8 rounded-xl bg-gradient-to-r from-[#A36B3B] to-[#C28B57] hover:from-[#8D5A30] hover:to-[#A36B3B] text-white font-bold font-sans text-xs uppercase tracking-wider transition-all flex items-center gap-2 shadow-lg disabled:opacity-50 cursor-pointer"
                      >
                        {uploadingHero ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Processing Hero Image...</span>
                          </>
                        ) : (
                          <>
                            <Plus className="h-4 w-4" />
                            <span>Add to {uploadHeroSection === 'home' ? 'Home' : 'Who We Are'} Collection</span>
                          </>
                        )}
                      </button>
                    </form>
                  </div>

                  {/* Active Hero Image Catalog & Filters */}
                  <div className="bg-[#1C1D21] border border-[#2D2A26] rounded-2xl p-6 sm:p-8">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 mb-6 border-b border-[#2D2A26]">
                      <div>
                        <h3 className="font-cinzel font-bold text-lg text-white">
                          Current Active Hero Image Collections
                        </h3>
                        <p className="text-xs font-sans text-[#D5C9B8] mt-1">
                          Review, switch sections, or delete images in real-time. Changes propagate to the website immediately.
                        </p>
                      </div>

                      {/* Filter Pills */}
                      <div className="flex items-center gap-2 bg-[#141416] p-1.5 rounded-xl border border-[#2D2A26] self-start sm:self-auto">
                        <button
                          type="button"
                          onClick={() => setHeroSectionFilter('all')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-sans font-bold transition-all cursor-pointer ${
                            heroSectionFilter === 'all'
                              ? 'bg-gradient-to-r from-[#A36B3B] to-[#C28B57] text-white shadow'
                              : 'text-[#8A8E96] hover:text-white'
                          }`}
                        >
                          All ({heroImagesList.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setHeroSectionFilter('home')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-sans font-bold transition-all cursor-pointer ${
                            heroSectionFilter === 'home'
                              ? 'bg-[#A36B3B]/20 text-[#E6C35C] border border-[#C28B57]/40 shadow'
                              : 'text-[#8A8E96] hover:text-white'
                          }`}
                        >
                          Home ({heroImagesList.filter(i => i.section === 'home').length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setHeroSectionFilter('who_we_are')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-sans font-bold transition-all cursor-pointer ${
                            heroSectionFilter === 'who_we_are'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow'
                              : 'text-[#8A8E96] hover:text-white'
                          }`}
                        >
                          Who We Are ({heroImagesList.filter(i => i.section === 'who_we_are').length})
                        </button>
                      </div>
                    </div>

                    {/* Image Cards Grid */}
                    {(() => {
                      const filtered = heroImagesList.filter(img => {
                        if (heroSectionFilter === 'home') return img.section === 'home';
                        if (heroSectionFilter === 'who_we_are') return img.section === 'who_we_are';
                        return true;
                      });

                      if (filtered.length === 0) {
                        return (
                          <div className="py-12 text-center border border-dashed border-[#2D2A26] rounded-2xl px-4 bg-[#141416]/50">
                            <ImageIcon className="h-10 w-10 text-[#8A8E96] mx-auto mb-2" />
                            <p className="text-sm font-bold text-white font-cinzel">No hero images in this section</p>
                            <p className="text-xs text-[#8A8E96] mt-1 font-sans">Upload a photo using the form above to add it to this section.</p>
                          </div>
                        );
                      }

                      return (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                          {filtered.map((img) => {
                            const isHome = img.section === 'home';
                            const targetSection: HeroSection = isHome ? 'who_we_are' : 'home';

                            return (
                              <div
                                key={img.id}
                                className="bg-[#141416] border border-[#2D2A26] hover:border-[#C28B57]/50 rounded-2xl overflow-hidden flex flex-col transition-all shadow-md group"
                              >
                                {/* Thumbnail */}
                                <div className="relative aspect-video bg-[#0C0D0E] overflow-hidden">
                                  <img
                                    src={img.imageUrl}
                                    alt={img.altText || img.title || 'Hero'}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                    referrerPolicy="no-referrer"
                                  />
                                  {/* Section Badge */}
                                  <div className="absolute top-3 left-3">
                                    <span className={`px-2.5 py-1 rounded-full text-[10px] font-sans font-bold tracking-wider uppercase shadow-md flex items-center gap-1.5 border ${
                                      isHome
                                        ? 'bg-[#1C1D21]/90 text-[#E6C35C] border-[#C28B57]/50 backdrop-blur-sm'
                                        : 'bg-emerald-950/90 text-emerald-300 border-emerald-500/50 backdrop-blur-sm'
                                    }`}>
                                      {isHome ? <Building2 className="h-3 w-3" /> : <Users className="h-3 w-3" />}
                                      <span>{isHome ? 'HOME HERO' : 'WHO WE ARE HERO'}</span>
                                    </span>
                                  </div>

                                  {/* External View Link */}
                                  <a
                                    href={img.imageUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="absolute top-3 right-3 p-1.5 rounded-lg bg-black/60 text-[#D5C9B8] hover:text-white backdrop-blur-sm opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                                    title="Open full-resolution image in new tab"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </a>
                                </div>

                                {/* Content Info */}
                                <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                                  <div>
                                    <h4 className="text-xs font-bold text-white line-clamp-1 font-cinzel">
                                      {img.title || 'Untitled Hero Image'}
                                    </h4>
                                    <p className="text-[11px] text-[#D5C9B8] mt-1 line-clamp-2 font-sans">
                                      {img.altText || 'No descriptive alt text'}
                                    </p>
                                    <p className="text-[9px] font-sans text-[#8A8E96] mt-2 truncate">
                                      {img.imageUrl}
                                    </p>
                                  </div>

                                  {/* Actions */}
                                  <div className="pt-3 border-t border-[#2D2A26] flex items-center justify-between gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleSwitchHeroSection(img, targetSection)}
                                      className={`px-3 py-1.5 rounded-lg text-[10px] font-sans font-bold tracking-wider uppercase transition-all cursor-pointer border flex items-center gap-1.5 ${
                                        isHome
                                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                                          : 'bg-[#A36B3B]/15 text-[#E6C35C] border-[#C28B57]/30 hover:bg-[#A36B3B]/25'
                                      }`}
                                      title={`Move this image to ${isHome ? 'Who We Are' : 'Home'}`}
                                    >
                                      <RefreshCw className="h-3 w-3" />
                                      <span>Move to {isHome ? 'Who We Are' : 'Home'}</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => handleDeleteHeroImage(img)}
                                      disabled={deletingHeroId === img.id}
                                      className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 transition-all cursor-pointer disabled:opacity-50"
                                      title="Delete image from collection"
                                    >
                                      {deletingHeroId === img.id ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <Trash2 className="h-3.5 w-3.5" />
                                      )}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

              {/* Site Settings Tab */}
              {activeSubTab === 'settings' && (
                <div className="bg-[#1C1D21] border border-[#2D2A26] rounded-2xl p-6 sm:p-8">
                  <div className="flex items-center gap-2 mb-6 border-b border-[#2D2A26] pb-4">
                    <Settings className="h-5 w-5 text-[#C28B57]" />
                    <h3 className="font-cinzel font-bold text-lg text-white">
                      Edit Site Preferences & Branding
                    </h3>
                  </div>

                  <form onSubmit={handleSaveSettings} className="space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold mb-1.5">
                          Church Name
                        </label>
                        <input
                          type="text"
                          required
                          value={churchNameSetting}
                          onChange={(e) => setChurchNameSetting(e.target.value)}
                          className="w-full bg-[#141416] border border-[#332F2A] focus:border-[#C28B57] rounded-xl py-3 px-4 text-xs font-sans text-white placeholder-[#8A8E96] focus:outline-none transition-all"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold mb-1.5">
                          Head / Resident Pastor
                        </label>
                        <input
                          type="text"
                          required
                          value={residentPastorSetting}
                          onChange={(e) => setResidentPastorSetting(e.target.value)}
                          className="w-full bg-[#141416] border border-[#332F2A] focus:border-[#C28B57] rounded-xl py-3 px-4 text-xs font-sans text-white placeholder-[#8A8E96] focus:outline-none transition-all"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold mb-1.5">
                        Resident Pastor Photo URL
                      </label>
                      <input
                        type="text"
                        required
                        value={pastorPhotoSetting}
                        onChange={(e) => setPastorPhotoSetting(e.target.value)}
                        className="w-full bg-[#141416] border border-[#332F2A] focus:border-[#C28B57] rounded-xl py-3 px-4 text-xs font-sans text-white placeholder-[#8A8E96] focus:outline-none transition-all"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold mb-1.5">
                          Contact Support Email
                        </label>
                        <input
                          type="email"
                          required
                          value={contactEmailSetting}
                          onChange={(e) => setContactEmailSetting(e.target.value)}
                          className="w-full bg-[#141416] border border-[#332F2A] focus:border-[#C28B57] rounded-xl py-3 px-4 text-xs font-sans text-white placeholder-[#8A8E96] focus:outline-none transition-all"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-sans uppercase tracking-wider text-[#8A8E96] font-semibold mb-1.5">
                          Contact Phone Number
                        </label>
                        <input
                          type="text"
                          required
                          value={contactPhoneSetting}
                          onChange={(e) => setContactPhoneSetting(e.target.value)}
                          className="w-full bg-[#141416] border border-[#332F2A] focus:border-[#C28B57] rounded-xl py-3 px-4 text-xs font-sans text-white placeholder-[#8A8E96] focus:outline-none transition-all"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      className="py-2.5 px-6 rounded-xl bg-gradient-to-r from-[#A36B3B] to-[#C28B57] hover:from-[#8D5A30] hover:to-[#A36B3B] text-xs font-bold font-sans uppercase tracking-wider text-white transition-all flex items-center gap-1.5 shadow-md cursor-pointer"
                    >
                      <CheckCircle2 className="h-4 w-4" /> Save Configuration
                    </button>
                  </form>
                </div>
              )}

              {/* SQL setup helper tab */}
              {activeSubTab === 'database' && (
                <div className="bg-[#1C1D21] border border-[#2D2A26] rounded-2xl p-6">
                  <div className="flex justify-between items-center mb-4 border-b border-[#2D2A26] pb-4">
                    <div>
                      <h4 className="font-cinzel font-bold text-lg text-white flex items-center gap-2">
                        <Database className="h-5 w-5 text-[#C28B57]" />
                        Supabase PostgreSQL SQL Script
                      </h4>
                      <p className="text-xs font-sans text-[#D5C9B8] mt-1">
                        Run this script in your Supabase SQL Editor to instantly provision all required tables.
                      </p>
                    </div>
                    <button
                      onClick={copyToClipboard}
                      className="py-2 px-4 rounded-xl bg-[#222326] hover:bg-[#2D2A26] border border-[#2D2A26] text-xs font-sans font-semibold text-white flex items-center gap-1.5 transition-all shrink-0 cursor-pointer"
                    >
                      <Clipboard className="h-4 w-4 text-[#C28B57]" />
                      <span>COPY SQL SCRIPT</span>
                    </button>
                  </div>

                  <div className="relative">
                    <pre className="bg-[#141416] p-5 rounded-2xl border border-[#2D2A26] text-left font-mono text-[11px] text-emerald-400/90 max-h-[450px] overflow-y-auto overflow-x-auto whitespace-pre select-all leading-relaxed">
                      {sqlSetupScript}
                    </pre>
                  </div>
                </div>
              )}

            </div>
          </div>
        )}

      </div>
    </div>
  );
}
