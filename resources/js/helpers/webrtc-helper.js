/**
 * WebRTC Helper for LDR Cinema Room
 */

export class LdrWebRtcHelper {
    constructor(roomId, isHost, onRemoteStream, onRemoteScreenStream, onSignalToSend) {
        this.roomId = roomId;
        this.isHost = isHost;
        this.onRemoteStream = onRemoteStream; // callback(stream) for webcam
        this.onRemoteScreenStream = onRemoteScreenStream; // callback(stream) for shared screen
        this.onSignalToSend = onSignalToSend; // callback(type, data) to send via Axios

        // Peer connections
        this.videoPeer = null;
        this.screenPeer = null;

        // Local streams
        this.localStream = null; // webcam & mic
        this.screenStream = null; // share screen

        // ICE servers configuration (STUN + TURN for NAT traversal in cloud environments)
        this.iceConfig = {
            iceServers: [
                { urls: 'stun:stun.l.google.com:19302' },
                { urls: 'stun:stun1.l.google.com:19302' },
                { urls: 'stun:stun2.l.google.com:19302' },
                { urls: 'stun:stun3.l.google.com:19302' },
                { urls: 'stun:stun4.l.google.com:19302' },
                // TURN relay servers (open relay project - for demo/testing)
                {
                    urls: 'turn:a.relay.metered.ca:80',
                    username: 'openrelayproject',
                    credential: 'openrelayproject',
                },
                {
                    urls: 'turn:a.relay.metered.ca:443',
                    username: 'openrelayproject',
                    credential: 'openrelayproject',
                },
                {
                    urls: 'turn:a.relay.metered.ca:443?transport=tcp',
                    username: 'openrelayproject',
                    credential: 'openrelayproject',
                },
            ],
            iceCandidatePoolSize: 100,
        };
    }

    /**
     * Start local webcam and mic
     */
    async startLocalVideo(videoEnabled = true, audioEnabled = true) {
        try {
            this.localStream = await navigator.mediaDevices.getUserMedia({
                video: videoEnabled ? { width: 640, height: 480, frameRate: 24 } : false,
                audio: audioEnabled
            });
            return this.localStream;
        } catch (error) {
            console.error("Gagal mengakses kamera/mikrofon:", error);
            // Fallback to audio only if camera is blocked/unavailable
            if (videoEnabled) {
                return this.startLocalVideo(false, audioEnabled);
            }
            throw error;
        }
    }

    /**
     * Initialize Video Call Peer Connection (Webcam & Mic)
     */
    initVideoPeer() {
        if (this.videoPeer) return;

        console.log("Menginisialisasi Video Peer Connection...");
        this.videoPeer = new RTCPeerConnection(this.iceConfig);

        // Add local tracks
        if (this.localStream) {
            this.localStream.getTracks().forEach(track => {
                this.videoPeer.addTrack(track, this.localStream);
            });
        }

        // Handle remote stream
        this.videoPeer.ontrack = (event) => {
            console.log("Menerima track video call dari remote peer");
            if (event.streams && event.streams[0]) {
                this.onRemoteStream(event.streams[0]);
            }
        };

        // Handle ICE Candidates
        this.videoPeer.onicecandidate = (event) => {
            if (event.candidate) {
                this.onSignalToSend('video-candidate', event.candidate);
            }
        };
    }

    /**
     * Host starts the video connection process by creating an Offer
     */
    async createVideoOffer() {
        this.initVideoPeer();
        try {
            const offer = await this.videoPeer.createOffer({
                offerToReceiveAudio: true,
                offerToReceiveVideo: true
            });
            await this.videoPeer.setLocalDescription(offer);
            this.onSignalToSend('video-offer', offer);
        } catch (error) {
            console.error("Gagal membuat WebRTC video offer:", error);
        }
    }

    /**
     * Guest handles the video offer and replies with an Answer
     */
    async handleVideoOffer(offer) {
        this.initVideoPeer();
        try {
            await this.videoPeer.setRemoteDescription(offer);
            const answer = await this.videoPeer.createAnswer();
            await this.videoPeer.setLocalDescription(answer);
            this.onSignalToSend('video-answer', answer);
        } catch (error) {
            console.error("Gagal merespon WebRTC video offer:", error);
        }
    }

    /**
     * Host handles the video answer from the Guest
     */
    async handleVideoAnswer(answer) {
        try {
            if (this.videoPeer) {
                await this.videoPeer.setRemoteDescription(answer);
            }
        } catch (error) {
            console.error("Gagal memproses WebRTC video answer:", error);
        }
    }

    /**
     * Handle incoming video call ICE candidates
     */
    async handleVideoCandidate(candidate) {
        try {
            if (this.videoPeer) {
                await this.videoPeer.addIceCandidate(new RTCIceCandidate(candidate));
            }
        } catch (error) {
            console.error("Gagal menambahkan ICE candidate video:", error);
        }
    }

    // ==========================================
    // SCREEN SHARING (VIRTUAL CINEMA) LOGIC
    // ==========================================

    /**
     * Host captures screen share media
     */
    async startScreenShare() {
        try {
            this.screenStream = await navigator.mediaDevices.getDisplayMedia({
                video: {
                    displaySurface: "browser",
                    cursor: "always",
                    width: { ideal: 1920 },
                    height: { ideal: 1080 },
                    frameRate: { ideal: 30 }
                },
                audio: {
                    echoCancellation: false,
                    noiseSuppression: false,
                    autoGainControl: false
                }
            });
            
            // Listen if user clicks "Stop Sharing" from browser native bar
            this.screenStream.getVideoTracks()[0].onended = () => {
                this.stopScreenShare();
            };

            // Initiate WebRTC Screen Share Connection
            await this.createScreenOffer();
            return this.screenStream;
        } catch (error) {
            console.error("Gagal menangkap layar share screen:", error);
            throw error;
        }
    }

    /**
     * Initialize Screen Sharing Peer Connection (One-way Host -> Guest)
     */
    initScreenPeer() {
        console.log("Menginisialisasi Screen Peer Connection...");
        this.screenPeer = new RTCPeerConnection(this.iceConfig);

        // Host adds screen share tracks
        if (this.isHost && this.screenStream) {
            this.screenStream.getTracks().forEach(track => {
                this.screenPeer.addTrack(track, this.screenStream);
            });
        }

        // Guest receives screen share tracks
        if (!this.isHost) {
            this.screenPeer.ontrack = (event) => {
                console.log("Menerima track screen sharing dari Host");
                if (event.streams && event.streams[0]) {
                    this.onRemoteScreenStream(event.streams[0]);
                }
            };
        }

        // Handle ICE Candidates
        this.screenPeer.onicecandidate = (event) => {
            if (event.candidate) {
                this.onSignalToSend('screen-candidate', event.candidate);
            }
        };
    }

    /**
     * Host creates Offer for screen share
     */
    async createScreenOffer() {
        this.initScreenPeer();
        try {
            const offer = await this.screenPeer.createOffer();
            await this.screenPeer.setLocalDescription(offer);
            this.onSignalToSend('screen-offer', offer);
        } catch (error) {
            console.error("Gagal membuat WebRTC screen offer:", error);
        }
    }

    /**
     * Guest handles Host's screen share offer
     */
    async handleScreenOffer(offer) {
        this.initScreenPeer();
        try {
            await this.screenPeer.setRemoteDescription(new RTCSessionDescription(offer));
            const answer = await this.screenPeer.createAnswer();
            await this.screenPeer.setLocalDescription(answer);
            this.onSignalToSend('screen-answer', answer);
        } catch (error) {
            console.error("Gagal merespon WebRTC screen offer:", error);
        }
    }

    /**
     * Host handles Guest's screen share answer
     */
    async handleScreenAnswer(answer) {
        try {
            if (this.screenPeer) {
                await this.screenPeer.setRemoteDescription(new RTCSessionDescription(answer));
            }
        } catch (error) {
            console.error("Gagal memproses WebRTC screen answer:", error);
        }
    }

    /**
     * Handle screen sharing ICE candidates
     */
    async handleScreenCandidate(candidate) {
        try {
            if (this.screenPeer) {
                await this.screenPeer.addIceCandidate(new RTCIceCandidate(candidate));
            }
        } catch (error) {
            console.error("Gagal menambahkan ICE candidate screen:", error);
        }
    }

    /**
     * Stop sharing screen
     */
    stopScreenShare() {
        if (this.screenStream) {
            this.screenStream.getTracks().forEach(track => track.stop());
            this.screenStream = null;
        }

        if (this.screenPeer) {
            this.screenPeer.close();
            this.screenPeer = null;
        }

        this.onSignalToSend('screen-stopped', null);
    }

    /**
     * Close all WebRTC connections
     */
    closeAll() {
        this.stopScreenShare();

        if (this.localStream) {
            this.localStream.getTracks().forEach(track => track.stop());
            this.localStream = null;
        }

        if (this.videoPeer) {
            this.videoPeer.close();
            this.videoPeer = null;
        }
    }
}
