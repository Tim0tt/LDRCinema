<script setup>
import { Head, useForm } from '@inertiajs/vue3';

const form = useForm({
    name: 'LDR Cinema Room',
    host_name: '',
});

const submit = () => {
    if (!form.host_name.trim()) {
        alert('Silakan masukkan nama Anda terlebih dahulu!');
        return;
    }
    // Save host name in session storage so we can read it in the room
    sessionStorage.setItem('ldr_nickname', form.host_name);
    form.post(route('room.store'));
};
</script>

<template>
    <Head title="Virtual Cinema Room LDR" />
    <div class="relative min-h-screen bg-slate-950 text-white flex flex-col justify-between overflow-hidden">
        <!-- Floating Romantic Orbs -->
        <div class="absolute top-1/4 left-1/4 w-96 h-96 bg-pink-600/20 rounded-full blur-[120px] animate-pulse"></div>
        <div class="absolute bottom-1/4 right-1/4 w-96 h-96 bg-purple-600/20 rounded-full blur-[120px] animate-pulse delay-700"></div>

        <!-- Header -->
        <header class="relative z-10 w-full max-w-7xl mx-auto px-6 py-6 flex items-center justify-between border-b border-white/5">
            <div class="flex items-center space-x-2">
                <span class="text-2xl font-bold bg-gradient-to-r from-pink-500 to-rose-400 bg-clip-text text-transparent flex items-center gap-2">
                    🍿 LDRCinema
                </span>
            </div>
            <div class="text-sm text-slate-400 font-medium">
                Satu Layar, Berjuta Rasa ❤️
            </div>
        </header>

        <!-- Main Hero Section -->
        <main class="relative z-10 w-full max-w-7xl mx-auto px-6 py-12 flex flex-col lg:flex-row items-center justify-between gap-12 flex-grow">
            <!-- Left Grid (Hero Text) -->
            <div class="flex-1 space-y-6 text-center lg:text-left">
                <div class="inline-flex items-center space-x-2 bg-pink-500/10 border border-pink-500/20 rounded-full px-4 py-1 text-xs text-pink-400 font-semibold uppercase tracking-wider">
                    <span>✨ Cinema Room Spesial LDR</span>
                </div>
                <h1 class="text-4xl md:text-5xl lg:text-6xl font-extrabold tracking-tight leading-tight">
                    Nonton Film Bareng <br class="hidden md:inline" />
                    <span class="bg-gradient-to-r from-pink-500 via-rose-400 to-purple-500 bg-clip-text text-transparent">
                        Pasangan Kamu
                    </span> <br />
                    Secara Real-Time!
                </h1>
                <p class="text-base md:text-lg text-slate-300 max-w-xl mx-auto lg:mx-0 leading-relaxed">
                    Meskipun jarak memisahkan, nikmati momen bioskop berdua. Dilengkapi **WebRTC Screen Sharing** resolusi tinggi, **Video Call** wajah, sinkronisasi **Live Chat**, interaksi **Floating Emoji**, serta **Audio Ducking** cerdas!
                </p>

                <!-- Micro-feature badges -->
                <div class="flex flex-wrap justify-center lg:justify-start gap-3 pt-2">
                    <span class="bg-slate-900 border border-white/5 rounded-lg px-3 py-1.5 text-xs text-slate-300 flex items-center gap-1.5">
                        🎥 Screen Share
                    </span>
                    <span class="bg-slate-900 border border-white/5 rounded-lg px-3 py-1.5 text-xs text-slate-300 flex items-center gap-1.5">
                        👤 Video Call
                    </span>
                    <span class="bg-slate-900 border border-white/5 rounded-lg px-3 py-1.5 text-xs text-slate-300 flex items-center gap-1.5">
                        🔊 Audio Ducking
                    </span>
                    <span class="bg-slate-900 border border-white/5 rounded-lg px-3 py-1.5 text-xs text-slate-300 flex items-center gap-1.5">
                        💖 Floating Emojis
                    </span>
                </div>
            </div>

            <!-- Right Grid (Create Room Glass Card) -->
            <div class="w-full max-w-md bg-white/[0.03] border border-white/10 backdrop-blur-xl rounded-2xl p-8 shadow-2xl relative">
                <div class="absolute -top-3 -right-3 bg-pink-500 text-white text-[10px] uppercase font-bold tracking-widest px-2.5 py-1 rounded-md shadow-md animate-bounce">
                    Gratis & Instan!
                </div>
                
                <h3 class="text-2xl font-bold text-white mb-2">Buat Bioskop Virtual 🎬</h3>
                <p class="text-sm text-slate-400 mb-6">Siapkan room dalam hitungan detik. Cukup masukkan nama Anda dan bagikan link ke pasangan!</p>

                <form @submit.prevent="submit" class="space-y-5">
                    <div>
                        <label for="host_name" class="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">Nama Panggilan Anda</label>
                        <input 
                            type="text" 
                            id="host_name" 
                            v-model="form.host_name" 
                            placeholder="Contoh: Rian" 
                            class="w-full bg-slate-950/50 border border-white/10 focus:border-pink-500 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-pink-500 transition-all"
                            required
                        />
                    </div>

                    <div>
                        <label for="room_name" class="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">Nama Bioskop / Judul Film (Opsional)</label>
                        <input 
                            type="text" 
                            id="room_name" 
                            v-model="form.name" 
                            placeholder="Contoh: Malam Mingguan ❤️" 
                            class="w-full bg-slate-950/50 border border-white/10 focus:border-pink-500 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-pink-500 transition-all"
                        />
                    </div>

                    <button 
                        type="submit" 
                        :disabled="form.processing"
                        class="w-full bg-gradient-to-r from-pink-500 via-rose-500 to-purple-600 hover:from-pink-600 hover:to-purple-700 text-white font-bold py-3.5 px-4 rounded-xl shadow-lg shadow-pink-500/20 hover:shadow-pink-500/30 transform hover:-translate-y-0.5 active:translate-y-0 transition-all flex items-center justify-center gap-2"
                    >
                        <span v-if="form.processing">Membuat Room...</span>
                        <span v-else class="flex items-center gap-2">Mulai Nonton Sekarang <span class="text-base">🚀</span></span>
                    </button>
                </form>
            </div>
        </main>

        <!-- Footer -->
        <footer class="relative z-10 w-full max-w-7xl mx-auto px-6 py-8 flex flex-col md:flex-row items-center justify-between border-t border-white/5 text-xs text-slate-500 gap-4">
            <div>
                © {{ new Date().getFullYear() }} LDRCinema. Dibuat dengan penuh ❤️ untuk merapatkan jarak.
            </div>
            <div class="flex items-center space-x-4">
                <span>Didukung oleh WebRTC & WebSockets (Laravel Reverb)</span>
            </div>
        </footer>
    </div>
</template>
