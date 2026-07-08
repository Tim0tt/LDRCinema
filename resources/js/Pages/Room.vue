<script setup>
import { Head, router } from '@inertiajs/vue3';
import { ref, onMounted, onUnmounted, nextTick } from 'vue';
import axios from 'axios';
import { LdrWebRtcHelper } from '../helpers/webrtc-helper';

const props = defineProps({
    room: {
        type: Object,
        required: true,
    },
    isHost: {
        type: Boolean,
        required: true,
    },
    initialChats: {
        type: Array,
        default: () => [],
    },
});

// User identification
const nickname = ref(sessionStorage.getItem('ldr_nickname') || '');
const partnerName = ref(props.isHost ? 'Guest' : 'Host');

// UI States
const isCinemaMode = ref(false); // hides chat, expands film video
const isDuckingEnabled = ref(true); // Audio Ducking active by default
const isMicMuted = ref(false);
const isCamOff = ref(false);
const isScreenSharing = ref(false);
const isPartnerConnected = ref(false);
const copySuccess = ref(false);

// Video Element Refs
const localVideoEl = ref(null);
const remoteVideoEl = ref(null);
const screenVideoEl = ref(null);

// Streams
const localCamStream = ref(null);
const remoteCamStream = ref(null);
const cinemaStream = ref(null); // Host screen share or Guest received screen share

// Chats & Messaging
const chats = ref([...props.initialChats]);
const newMessage = ref('');
const chatScrollContainer = ref(null);

// Emojis
const floatingEmojis = ref([]); // { id, char, left }
let emojiIdCounter = 0;

// WebRTC instance
let webrtc = null;

// Audio Contexts for Audio Ducking
let localAudioContext = null;
let remoteAudioContext = null;
let localAnalyser = null;
let remoteAnalyser = null;
let duckingInterval = null;
let silenceTimer = null;
let isSpeaking = ref(false);

// Invite Link
const cleanUrl = new URL(window.location.href);
cleanUrl.searchParams.delete('host');
const inviteLink = ref(cleanUrl.toString());

// Form Prompt for Nickname
const showNicknamePrompt = ref(false);
const promptName = ref('');

onMounted(async () => {
    // 1. Check if nickname is set
    if (!nickname.value) {
        showNicknamePrompt.value = true;
    } else {
        await initRoom();
    }
});

onUnmounted(() => {
    // Clean up connections and intervals
    if (webrtc) {
        webrtc.closeAll();
    }
    if (duckingInterval) {
        clearInterval(duckingInterval);
    }
    if (localAudioContext) {
        localAudioContext.close();
    }
    if (remoteAudioContext) {
        remoteAudioContext.close();
    }
    // Unsubscribe from Echo
    window.Echo.leave(`room.${props.room.id}`);
});

const submitNickname = async () => {
    if (!promptName.value.trim()) return;
    nickname.value = promptName.value.trim();
    sessionStorage.setItem('ldr_nickname', nickname.value);
    showNicknamePrompt.value = false;
    await initRoom();
};

const initRoom = async () => {
    // Scroll chats to bottom
    scrollToBottom();

    // 2. Initialize WebRTC helper
    webrtc = new LdrWebRtcHelper(
        props.room.id,
        props.isHost,
        (camStream) => {
            // Callback remote camera received
            console.log("Mendapatkan remote camera stream dengan tracks:", 
                camStream.getVideoTracks().length, "video,", 
                camStream.getAudioTracks().length, "audio");
            remoteCamStream.value = camStream;
            isPartnerConnected.value = true;
            nextTick(() => {
                if (remoteVideoEl.value) {
                    remoteVideoEl.value.srcObject = camStream;
                }
            });
            // Setup audio ducking on remote stream
            setupRemoteAudioAnalysis(camStream);
        },
        (screenStream) => {
            // Callback remote screen sharing received
            console.log("Mendapatkan remote screen sharing stream");
            cinemaStream.value = screenStream;
            isScreenSharing.value = true;
            nextTick(() => {
                if (screenVideoEl.value) {
                    screenVideoEl.value.srcObject = screenStream;
                }
            });
        },
        async (type, data) => {
            // Send signals through Laravel Reverb signaling controller
            await axios.post(route('room.signal', props.room.id), {
                signal: { type, data }
            });
        }
    );

    // 3. Connect Local Media (Cam & Mic)
    try {
        const stream = await webrtc.startLocalVideo(true, true);
        localCamStream.value = stream;
        if (localVideoEl.value) {
            localVideoEl.value.srcObject = stream;
        }
        setupLocalAudioAnalysis(stream);
    } catch (e) {
        console.warn("Kamera atau mikrofon diblokir atau tidak tersedia.", e);
    }

    // 4. Subscribe to Laravel Echo Public Channel for Signaling and Chats
    window.Echo.channel(`room.${props.room.id}`)
        .listen('.webrtc-signal', (payload) => {
            const { type, data } = payload.signal || payload;
            console.log("Menerima signaling event:", type);

            if (type === 'guest-joined') {
                isPartnerConnected.value = true;
                if (props.isHost) {
                    // Host initiates video call
                    webrtc.createVideoOffer();
                    // Alert partner name
                    partnerName.value = 'Pasangan Kamu';
                    // Re-share screen if host is already sharing
                    if (isScreenSharing.value && webrtc.screenStream) {
                        webrtc.createScreenOffer();
                    }
                }
            } else if (type === 'video-offer' && !props.isHost) {
                webrtc.handleVideoOffer(data);
                partnerName.value = 'Pasangan Kamu';
                isPartnerConnected.value = true;
            } else if (type === 'video-answer' && props.isHost) {
                webrtc.handleVideoAnswer(data);
            } else if (type === 'video-candidate') {
                webrtc.handleVideoCandidate(data);
            } else if (type === 'screen-offer' && !props.isHost) {
                webrtc.handleScreenOffer(data);
                isScreenSharing.value = true;
            } else if (type === 'screen-answer' && props.isHost) {
                webrtc.handleScreenAnswer(data);
            } else if (type === 'screen-candidate') {
                webrtc.handleScreenCandidate(data);
            } else if (type === 'screen-stopped' && !props.isHost) {
                console.log("Host menghentikan share screen");
                isScreenSharing.value = false;
                cinemaStream.value = null;
                if (screenVideoEl.value) {
                    screenVideoEl.value.srcObject = null;
                }
            }
        })
        .listen('.chat-message', (payload) => {
            console.log("Menerima pesan chat baru:", payload);
            chats.value.push(payload.chat);
            scrollToBottom();
        })
        .listen('.emoji-reaction', (payload) => {
            console.log("Menerima reaksi emoji baru:", payload);
            triggerFloatingEmoji(payload.emoji);
        });

    // 5. If Guest, trigger signaling request to notify Host
    if (!props.isHost) {
        partnerName.value = 'Pasangan Kamu';
        await axios.post(route('room.signal', props.room.id), {
            signal: { type: 'guest-joined', data: nickname.value }
        });
    }

    // 6. Start the Audio Ducking monitoring loop
    startDuckingLoop();
};

// ==========================================
// AUDIO DUCKING (WEB AUDIO API) MONITORING
// ==========================================

const setupLocalAudioAnalysis = (stream) => {
    if (!stream.getAudioTracks().length) return;
    try {
        localAudioContext = new (window.AudioContext || window.webkitAudioContext)();
        localAnalyser = localAudioContext.createAnalyser();
        const source = localAudioContext.createMediaStreamSource(stream);
        source.connect(localAnalyser);
        localAnalyser.fftSize = 128;
    } catch (e) {
        console.error("Gagal mengeset analisis audio lokal:", e);
    }
};

const setupRemoteAudioAnalysis = (stream) => {
    if (!stream.getAudioTracks().length) return;
    try {
        remoteAudioContext = new (window.AudioContext || window.webkitAudioContext)();
        remoteAnalyser = remoteAudioContext.createAnalyser();
        const source = remoteAudioContext.createMediaStreamSource(stream);
        source.connect(remoteAnalyser);
        remoteAnalyser.fftSize = 128;
    } catch (e) {
        console.error("Gagal mengeset analisis audio remote:", e);
    }
};

const startDuckingLoop = () => {
    const localBuffer = localAnalyser ? new Uint8Array(localAnalyser.frequencyBinCount) : null;
    const remoteBuffer = remoteAnalyser ? new Uint8Array(remoteAnalyser.frequencyBinCount) : null;
    
    let currentCinemaVolume = 1.0;

    duckingInterval = setInterval(() => {
        if (!isDuckingEnabled.value || !screenVideoEl.value || !isScreenSharing.value) {
            // Restores default 100% volume if ducking is disabled or no video
            if (screenVideoEl.value && screenVideoEl.value.volume !== 1.0) {
                screenVideoEl.value.volume = 1.0;
            }
            isSpeaking.value = false;
            return;
        }

        let localLevel = 0;
        let remoteLevel = 0;

        if (localAnalyser && !isMicMuted.value && localBuffer) {
            localAnalyser.getByteFrequencyData(localBuffer);
            let sum = 0;
            for (let i = 0; i < localBuffer.length; i++) {
                sum += localBuffer[i];
            }
            localLevel = sum / localBuffer.length;
        }

        if (remoteAnalyser && remoteBuffer) {
            remoteAnalyser.getByteFrequencyData(remoteBuffer);
            let sum = 0;
            for (let i = 0; i < remoteBuffer.length; i++) {
                sum += remoteBuffer[i];
            }
            remoteLevel = sum / remoteBuffer.length;
        }

        // Voice detection threshold (average frequency amplitude > 10 out of 255)
        const speechThreshold = 10;
        const localSpeaking = localLevel > speechThreshold;
        const remoteSpeaking = remoteLevel > speechThreshold;

        if (localSpeaking || remoteSpeaking) {
            isSpeaking.value = true;
            if (silenceTimer) {
                clearTimeout(silenceTimer);
                silenceTimer = null;
            }
        } else {
            // If silence is detected, we trigger a fade-back delay window of 1.5s
            if (isSpeaking.value && !silenceTimer) {
                silenceTimer = setTimeout(() => {
                    isSpeaking.value = false;
                    silenceTimer = null;
                }, 1500);
            }
        }

        // SMOOTH LERP TRANSITION FOR AUDIO FADE (ke 20% vs ke 100%)
        const targetVolume = isSpeaking.value ? 0.2 : 1.0;
        
        // Lerp step: volume changes by 15% towards target on each interval (100ms)
        currentCinemaVolume += (targetVolume - currentCinemaVolume) * 0.15;
        
        // Set the volume safely
        if (screenVideoEl.value) {
            screenVideoEl.value.volume = Math.max(0, Math.min(1, currentCinemaVolume));
        }
    }, 100);
};

// ==========================================
// SCREEN SHARING CONTROLS
// ==========================================

const toggleScreenShare = async () => {
    if (!props.isHost) return;

    if (isScreenSharing.value) {
        webrtc.stopScreenShare();
        isScreenSharing.value = false;
        cinemaStream.value = null;
        if (screenVideoEl.value) {
            screenVideoEl.value.srcObject = null;
        }
    } else {
        try {
            const stream = await webrtc.startScreenShare();
            cinemaStream.value = stream;
            isScreenSharing.value = true;
            nextTick(() => {
                if (screenVideoEl.value) {
                    screenVideoEl.value.srcObject = stream;
                }
            });
        } catch (e) {
            console.error("Gagal memulai screen share:", e);
        }
    }
};

// ==========================================
// MEDIA CONTROLS
// ==========================================

const toggleMic = () => {
    if (localCamStream.value) {
        const audioTrack = localCamStream.value.getAudioTracks()[0];
        if (audioTrack) {
            audioTrack.enabled = !audioTrack.enabled;
            isMicMuted.value = !audioTrack.enabled;
        }
    }
};

const toggleCam = () => {
    if (localCamStream.value) {
        const videoTrack = localCamStream.value.getVideoTracks()[0];
        if (videoTrack) {
            videoTrack.enabled = !videoTrack.enabled;
            isCamOff.value = !videoTrack.enabled;
        }
    }
};

// ==========================================
// COPY INVITE LINK
// ==========================================

const copyInviteLink = async () => {
    try {
        await navigator.clipboard.writeText(inviteLink.value);
        copySuccess.value = true;
        setTimeout(() => {
            copySuccess.value = false;
        }, 2000);
    } catch (err) {
        console.error("Gagal menyalin link:", err);
    }
};

// ==========================================
// CHAT FUNCTIONALITY
// ==========================================

const sendChatMessage = async () => {
    if (!newMessage.value.trim()) return;

    const messageData = {
        sender_name: nickname.value || 'Anonymous',
        message: newMessage.value.trim()
    };

    newMessage.value = '';

    try {
        const response = await axios.post(route('room.chat', props.room.id), messageData);
        // Push own message immediately
        chats.value.push(response.data);
        scrollToBottom();
    } catch (e) {
        console.error("Gagal mengirim pesan chat:", e);
    }
};

const scrollToBottom = () => {
    nextTick(() => {
        if (chatScrollContainer.value) {
            chatScrollContainer.value.scrollTop = chatScrollContainer.value.scrollHeight;
        }
    });
};

// ==========================================
// FLOATING EMOJI REACTION CONTROLS
// ==========================================

const sendEmojiReaction = async (emoji) => {
    // 1. Immediate local render
    triggerFloatingEmoji(emoji);

    // 2. Broadcast via Reverb to Partner
    try {
        await axios.post(route('room.emoji', props.room.id), { emoji });
    } catch (e) {
        console.error("Gagal mengirim emoji reaction:", e);
    }
};

const triggerFloatingEmoji = (emoji) => {
    const id = emojiIdCounter++;
    const left = Math.floor(Math.random() * 60) + 20; // 20% to 80% screen width
    floatingEmojis.value.push({ id, char: emoji, left });

    // Auto remove after 2.2 seconds to clear memory
    setTimeout(() => {
        floatingEmojis.value = floatingEmojis.value.filter(item => item.id !== id);
    }, 2200);
};

const exitRoom = () => {
    if (confirm("Apakah Anda yakin ingin keluar dari room bioskop ini?")) {
        router.visit('/');
    }
};
</script>

<template>
    <Head :title="room.name" />

    <!-- Nickname Prompt Overlay -->
    <div v-if="showNicknamePrompt" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 backdrop-blur-md">
        <div class="w-full max-w-sm bg-slate-900 border border-white/10 rounded-2xl p-8 shadow-2xl space-y-6">
            <div class="text-center space-y-2">
                <span class="text-3xl">🍿</span>
                <h3 class="text-xl font-bold text-white">Masukkan Nama Panggilan</h3>
                <p class="text-xs text-slate-400">Nama ini akan digunakan dalam percakapan chat bioskop berdua.</p>
            </div>
            <form @submit.prevent="submitNickname" class="space-y-4">
                <input 
                    type="text" 
                    v-model="promptName" 
                    placeholder="Contoh: Sarah / Budi" 
                    maxlength="20"
                    class="w-full bg-slate-950 border border-white/10 focus:border-pink-500 rounded-xl px-4 py-3 text-white focus:outline-none focus:ring-1 focus:ring-pink-500 text-center transition-all"
                    required
                    autoFocus
                />
                <button 
                    type="submit" 
                    class="w-full bg-gradient-to-r from-pink-500 to-rose-500 text-white font-bold py-3 rounded-xl shadow-lg hover:from-pink-600 transition-all"
                >
                    Masuk Bioskop 🎬
                </button>
            </form>
        </div>
    </div>

    <!-- Main Container -->
    <div class="min-h-screen bg-slate-950 text-white flex flex-col justify-between overflow-hidden relative">
        
        <!-- Header -->
        <header class="relative z-10 bg-slate-900/60 border-b border-white/5 px-6 py-4 flex items-center justify-between backdrop-blur-md">
            <div class="flex items-center space-x-3">
                <span class="text-lg">🍿</span>
                <div>
                    <h2 class="text-sm font-bold text-white flex items-center gap-2">
                        {{ room.name }}
                        <span v-if="isHost" class="bg-pink-500/20 text-pink-400 text-[10px] px-2 py-0.5 rounded font-bold uppercase tracking-wider">Host</span>
                        <span v-else class="bg-purple-500/20 text-purple-400 text-[10px] px-2 py-0.5 rounded font-bold uppercase tracking-wider">Guest</span>
                    </h2>
                    <p class="text-[10px] text-slate-400 font-medium">Link Room LDR aktif</p>
                </div>
            </div>

            <!-- Controls (Invite, Exit) -->
            <div class="flex items-center space-x-3">
                <button 
                    @click="copyInviteLink" 
                    class="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs px-3.5 py-2 rounded-xl border border-white/5 flex items-center gap-1.5 transition-all shadow-md active:scale-95"
                >
                    <span>🔗</span>
                    <span>{{ copySuccess ? 'Tersalin!' : 'Copy Invite Link' }}</span>
                </button>
                <button 
                    @click="exitRoom" 
                    class="bg-rose-500/10 hover:bg-rose-500 border border-rose-500/20 hover:border-rose-500 text-rose-400 hover:text-white text-xs px-3.5 py-2 rounded-xl transition-all shadow-md active:scale-95"
                >
                    Keluar 🚪
                </button>
            </div>
        </header>

        <!-- Main Body -->
        <main class="flex-grow flex flex-col lg:flex-row overflow-hidden relative z-10">
            
            <!-- LEFT PANEL: Cinema & Chat (70%) -->
            <div class="flex-grow flex flex-col transition-all duration-300 relative border-r border-white/5" :class="isCinemaMode ? 'lg:w-full' : 'lg:w-[72%]'">
                
                <!-- CINEMA VIDEO SCREEN -->
                <div class="flex-grow bg-slate-950 flex flex-col items-center justify-center relative group min-h-[350px]">
                    <!-- Floating Emoji Container Layer -->
                    <div class="absolute inset-0 z-20 pointer-events-none overflow-hidden">
                        <span 
                            v-for="emoji in floatingEmojis" 
                            :key="emoji.id"
                            class="absolute bottom-6 text-5xl select-none animate-float-up pointer-events-none"
                            :style="{ left: emoji.left + '%' }"
                        >
                            {{ emoji.char }}
                        </span>
                    </div>

                    <!-- Voice Ducking Indicator Glow -->
                    <div 
                        v-if="isSpeaking && isDuckingEnabled" 
                        class="absolute inset-0 border-2 border-pink-500/20 pointer-events-none z-10 transition-opacity duration-300 animate-pulse"
                    ></div>

                    <!-- Cinematic Video Player -->
                    <video 
                        v-show="isScreenSharing"
                        ref="screenVideoEl" 
                        autoplay 
                        playsinline 
                        class="w-full h-full max-h-[75vh] object-contain bg-black shadow-2xl relative z-10"
                    ></video>

                    <!-- Cinema Waiting Screen -->
                    <div v-if="!isScreenSharing" class="text-center space-y-6 p-8 max-w-md relative z-10">
                        <div class="w-20 h-20 bg-slate-900 border border-white/5 rounded-full flex items-center justify-center mx-auto text-3xl shadow-xl shadow-pink-500/5 animate-pulse">
                            🎬
                        </div>
                        <div class="space-y-2">
                            <h3 class="text-lg font-bold text-white">Menunggu Bioskop Dimulai...</h3>
                            <p class="text-xs text-slate-400 leading-relaxed">
                                <span v-if="isHost">Silakan klik tombol **"Start Share Screen"** di panel bawah untuk memutar film atau streaming dari tab browser Anda!</span>
                                <span v-else>Pasangan Anda (Host) belum membagikan layar film. Santai dulu, obrolan chat Anda aktif!</span>
                            </p>
                        </div>
                        <div v-if="isHost" class="pt-2">
                            <button 
                                @click="toggleScreenShare" 
                                class="bg-gradient-to-r from-pink-500 to-rose-500 hover:from-pink-600 text-white font-semibold text-xs px-6 py-3 rounded-xl shadow-lg transition-all"
                            >
                                Share Screen Film Sekarang 🚀
                            </button>
                        </div>
                    </div>

                    <!-- Floating Emoji Bar (Only Visible in Cinema Mode or Hover over video) -->
                    <div class="absolute bottom-4 left-1/2 transform -translate-x-1/2 z-30 bg-slate-900/80 border border-white/10 backdrop-blur-md rounded-2xl px-5 py-2.5 flex items-center space-x-3.5 shadow-2xl transition-all duration-300 opacity-90 group-hover:opacity-100">
                        <span class="text-[10px] font-bold text-slate-400 uppercase tracking-widest mr-1">Reaksi:</span>
                        <button @click="sendEmojiReaction('❤️')" class="text-2xl hover:scale-125 transition-transform active:scale-95">❤️</button>
                        <button @click="sendEmojiReaction('😂')" class="text-2xl hover:scale-125 transition-transform active:scale-95">😂</button>
                        <button @click="sendEmojiReaction('😱')" class="text-2xl hover:scale-125 transition-transform active:scale-95">😱</button>
                        <button @click="sendEmojiReaction('😭')" class="text-2xl hover:scale-125 transition-transform active:scale-95">😭</button>
                    </div>

                    <!-- Voice ducking visual overlay note -->
                    <div v-if="isSpeaking && isDuckingEnabled" class="absolute top-4 right-4 z-30 bg-pink-500/20 border border-pink-500/30 text-pink-400 text-[10px] px-2.5 py-1.5 rounded-xl flex items-center gap-1.5 backdrop-blur-sm">
                        <span class="w-1.5 h-1.5 bg-pink-500 rounded-full animate-ping"></span>
                        Ducking (Volume Film 20%)
                    </div>
                </div>

                <!-- LIVE CHAT AREA (COLLAPSIBLE) -->
                <div v-show="!isCinemaMode" class="h-64 border-t border-white/5 flex flex-col bg-slate-900/30 relative">
                    <!-- Chat Header -->
                    <div class="px-5 py-2.5 bg-slate-900/50 border-b border-white/5 flex items-center justify-between text-xs text-slate-400">
                        <span class="font-bold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                            <span>💬</span> Live Obrolan Chat
                        </span>
                        <span class="text-[10px]">Reverb WebSockets Active</span>
                    </div>

                    <!-- Message Feed -->
                    <div ref="chatScrollContainer" class="flex-grow p-4 overflow-y-auto space-y-3">
                        <!-- Welcome Chat Notice -->
                        <div class="text-[10px] text-center text-slate-500 italic max-w-xs mx-auto py-1">
                            Selamat datang di bioskop privat Anda. Selamat menonton berdua! 🍿✨
                        </div>

                        <div 
                            v-for="(chat, i) in chats" 
                            :key="i"
                            class="flex flex-col max-w-[80%]"
                            :class="chat.sender_name === nickname ? 'ml-auto items-end' : 'mr-auto items-start'"
                        >
                            <span class="text-[9px] text-slate-500 font-semibold mb-0.5 px-1">{{ chat.sender_name }}</span>
                            <div 
                                class="rounded-2xl px-4 py-2 text-xs shadow-md"
                                :class="chat.sender_name === nickname 
                                    ? 'bg-gradient-to-r from-pink-500 to-rose-500 text-white rounded-tr-none' 
                                    : 'bg-slate-800 text-slate-200 rounded-tl-none'"
                            >
                                {{ chat.message }}
                            </div>
                        </div>
                    </div>

                    <!-- Send Box Form -->
                    <form @submit.prevent="sendChatMessage" class="p-3 border-t border-white/5 bg-slate-900/50 flex gap-2">
                        <input 
                            type="text" 
                            v-model="newMessage"
                            placeholder="Ketik pesan mesra di sini..."
                            class="flex-grow bg-slate-950 border border-white/5 focus:border-pink-500 text-xs text-white rounded-xl px-4 py-3 focus:outline-none transition-all placeholder-slate-500 focus:ring-1 focus:ring-pink-500"
                        />
                        <button 
                            type="submit"
                            class="bg-pink-500 hover:bg-pink-600 text-white text-xs font-bold px-5 rounded-xl transition-all shadow-md shadow-pink-500/10 active:scale-95"
                        >
                            Kirim
                        </button>
                    </form>
                </div>
            </div>

            <!-- RIGHT PANEL: Video Cameras & Audio Settings (30%) -->
            <div 
                v-show="!isCinemaMode"
                class="w-full lg:w-[28%] bg-slate-900/40 flex flex-col justify-between overflow-y-auto border-l border-white/5"
            >
                <!-- CAMERAS GRID -->
                <div class="p-5 space-y-5">
                    <h4 class="text-xs font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                        <span>👤</span> Video Call Wajah
                    </h4>

                    <!-- Host Camera Box -->
                    <div class="relative bg-slate-950 border border-white/5 rounded-2xl overflow-hidden aspect-video shadow-lg group">
                        <video 
                            ref="localVideoEl"
                            autoplay 
                            muted 
                            playsinline
                            class="w-full h-full object-cover scale-x-[-1]"
                        ></video>
                        <div class="absolute inset-0 bg-slate-950/70 flex flex-col items-center justify-center space-y-2 z-10 transition-opacity" v-if="isCamOff">
                            <span class="text-xl">🎥❌</span>
                            <span class="text-[10px] text-slate-400">Kamera Mati</span>
                        </div>
                        <div class="absolute bottom-2.5 left-2.5 z-20 bg-slate-900/80 border border-white/5 px-2 py-0.5 rounded text-[9px] font-bold text-slate-300">
                            {{ nickname }} (Anda)
                        </div>
                        <div class="absolute top-2.5 right-2.5 z-20 flex space-x-1">
                            <span v-if="isMicMuted" class="bg-rose-500/90 text-[8px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider text-white">Muted</span>
                            <span class="bg-pink-500/90 text-[8px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider text-white">Host</span>
                        </div>
                    </div>

                    <!-- Guest/Partner Camera Box -->
                    <div class="relative bg-slate-950 border border-white/5 rounded-2xl overflow-hidden aspect-video shadow-lg group">
                        <video 
                            ref="remoteVideoEl"
                            autoplay 
                            playsinline
                            class="w-full h-full object-cover"
                        ></video>
                        
                        <!-- Not Connected Box -->
                        <div class="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center p-4 text-center z-10" v-if="!isPartnerConnected">
                            <div class="w-10 h-10 bg-slate-900 border border-white/5 rounded-full flex items-center justify-center mb-2.5 text-lg animate-pulse">
                                ⏳
                            </div>
                            <h5 class="text-xs font-semibold text-slate-300">Menunggu Pasangan...</h5>
                            <p class="text-[9px] text-slate-500 mt-1 max-w-[150px]">Koneksi otomatis WebRTC begitu link dibuka pasangan.</p>
                        </div>

                        <div class="absolute bottom-2.5 left-2.5 z-20 bg-slate-900/80 border border-white/5 px-2 py-0.5 rounded text-[9px] font-bold text-slate-300">
                            {{ partnerName }}
                        </div>
                        <div class="absolute top-2.5 right-2.5 z-20">
                            <span class="bg-purple-500/90 text-[8px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider text-white">Guest</span>
                        </div>
                    </div>
                </div>

                <!-- SETTINGS & CONTROLS -->
                <div class="p-5 border-t border-white/5 bg-slate-950/40 space-y-6">
                    <h4 class="text-xs font-bold text-slate-400 uppercase tracking-widest">
                        Pengaturan Room
                    </h4>

                    <!-- Dynamic Ducking toggle card -->
                    <div class="bg-slate-900/80 border border-white/5 rounded-2xl p-4 space-y-3 shadow-md">
                        <div class="flex items-center justify-between">
                            <span class="text-xs font-bold text-slate-200">🔊 Audio Ducking</span>
                            <label class="relative inline-flex items-center cursor-pointer select-none">
                                <input type="checkbox" v-model="isDuckingEnabled" class="sr-only peer">
                                <div class="w-9 h-5 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-400 after:border-slate-300 after:border after:rounded-full after:height-4 after:w-4 after:transition-all peer-checked:bg-pink-500 peer-checked:after:bg-white"></div>
                            </label>
                        </div>
                        <p class="text-[10px] text-slate-400 leading-relaxed">
                            Mengecilkan suara film otomatis ke **20%** ketika Anda atau pasangan sedang berbicara, lalu kembali normal secara otomatis!
                        </p>
                    </div>

                    <!-- Host screen share quick button -->
                    <div v-if="isHost" class="space-y-2">
                        <span class="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Fitur Host:</span>
                        <button 
                            @click="toggleScreenShare" 
                            class="w-full font-bold text-xs py-3.5 rounded-xl border flex items-center justify-center gap-2 transition-all shadow-md active:scale-95"
                            :class="isScreenSharing 
                                ? 'bg-rose-500/10 hover:bg-rose-500/20 border-rose-500/30 text-rose-400' 
                                : 'bg-pink-500 hover:bg-pink-600 border-pink-500 text-white shadow-pink-500/10'"
                        >
                            <span>{{ isScreenSharing ? '⏹️ Stop Share Screen' : '🖥️ Start Share Screen' }}</span>
                        </button>
                    </div>

                    <!-- Camera & Mic Toggles -->
                    <div class="grid grid-cols-2 gap-2">
                        <button 
                            @click="toggleMic" 
                            class="py-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 active:scale-95"
                            :class="isMicMuted 
                                ? 'bg-rose-500/15 border-rose-500/30 text-rose-400' 
                                : 'bg-slate-800 hover:bg-slate-700 border-white/5 text-slate-300'"
                        >
                            <span>{{ isMicMuted ? '🎙️ Muted' : '🎙️ Mic On' }}</span>
                        </button>
                        <button 
                            @click="toggleCam" 
                            class="py-3 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 active:scale-95"
                            :class="isCamOff 
                                ? 'bg-rose-500/15 border-rose-500/30 text-rose-400' 
                                : 'bg-slate-800 hover:bg-slate-700 border-white/5 text-slate-300'"
                        >
                            <span>{{ isCamOff ? '📷 Cam Off' : '📷 Cam On' }}</span>
                        </button>
                    </div>
                </div>
            </div>
        </main>

        <!-- CINEMA TOGGLE ROW -->
        <div class="relative z-10 bg-slate-900 border-t border-white/5 px-6 py-3 flex justify-between items-center text-slate-400 text-xs">
            <div class="flex items-center space-x-3">
                <span class="text-slate-500">Mencari tombol Cinema Mode?</span>
                <button 
                    @click="isCinemaMode = !isCinemaMode"
                    class="bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold px-4 py-1.5 rounded-lg border border-white/5 transition-all text-[11px]"
                >
                    {{ isCinemaMode ? '📺 Tampilkan Chat (Normal)' : '🎬 Masuk Cinema Mode (Hide Chat)' }}
                </button>
            </div>
            <div class="text-[10px] text-slate-500">
                LDRCinema v1.0 • P2P Connection
            </div>
        </div>

    </div>
</template>

<style>
/* FADE IN FLOATING EMOJI CSS ANIMATIONS */
@keyframes floatUp {
    0% {
        transform: translateY(20px) scale(0.5);
        opacity: 0;
    }
    10% {
        opacity: 1;
    }
    90% {
        opacity: 0.9;
    }
    100% {
        transform: translateY(-45vh) scale(1.4) rotate(10deg);
        opacity: 0;
    }
}

.animate-float-up {
    animation: floatUp 2.2s cubic-bezier(0.25, 1, 0.50, 1) forwards;
}

/* Slide up animations for prompt inputs */
.peer-checked\:bg-pink-500:checked {
    background-color: #ec4899;
}
</style>
