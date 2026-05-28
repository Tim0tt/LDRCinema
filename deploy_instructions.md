# Panduan Deployment: LDRCinema ke Ubuntu Server (Antigravity Cloud VPS)

Karena WebRTC (`getUserMedia` dan `getDisplayMedia`) mewajibkan koneksi aman **HTTPS** di lingkungan produksi, ikuti panduan konfigurasi server ini untuk men-deploy aplikasi LDRCinema ke Ubuntu Server Anda secara aman dan kokoh.

---

## 1. Persiapan Server & Codebase

1. **Clone repository & Instal Dependensi**:
   ```bash
   cd /var/www/ldrcinema
   composer install --no-dev --optimize-autoloader
   npm install
   npm run build
   ```

2. **Atur Hak Akses Folder**:
   ```bash
   chown -R www-data:www-data /var/www/ldrcinema
   chmod -R 775 /var/www/ldrcinema/storage
   chmod -R 775 /var/www/ldrcinema/bootstrap/cache
   ```

3. **Konfigurasi Produksi `.env`**:
   Sesuaikan konfigurasi environment Laravel Reverb Anda agar mendukung koneksi SSL (WSS):
   ```env
   APP_NAME="LDR Cinema"
   APP_ENV=production
   APP_DEBUG=false
   APP_URL=https://domaingamekamu.com

   # Konfigurasi Broadcaster & Reverb Produksi
   BROADCAST_CONNECTION=reverb
   
   REVERB_APP_ID=620949
   REVERB_APP_KEY=ej060g5geqiqmjlbgo0u
   REVERB_APP_SECRET=5se8d4whfrsgwo9rrsd4
   REVERB_HOST="domaingamekamu.com"
   REVERB_PORT=443
   REVERB_SCHEME=https

   VITE_REVERB_APP_KEY="${REVERB_APP_KEY}"
   VITE_REVERB_HOST="${REVERB_HOST}"
   VITE_REVERB_PORT="${REVERB_PORT}"
   VITE_REVERB_SCHEME="${REVERB_SCHEME}"
   ```

---

## 2. Nginx Reverse Proxy & SSL (Certbot)

Nginx akan mendengarkan port `80` dan `443` (SSL). Semua permintaan WebSocket (`/app/*`) akan diarahkan oleh Nginx ke server Laravel Reverb yang berjalan di port internal `8080`.

1. **Buat file konfigurasi Nginx** (`/etc/nginx/sites-available/ldrcinema`):
   ```nginx
   server {
       listen 80;
       server_name domaingamekamu.com;
       return 301 https://$host$request_uri;
   }

   server {
       listen 443 ssl http2;
       server_name domaingamekamu.com;

       root /var/www/ldrcinema/public;
       index index.php;

       # SSL Let's Encrypt (Dibuat otomatis oleh Certbot)
       ssl_certificate /etc/letsencrypt/live/domaingamekamu.com/fullchain.pem;
       ssl_certificate_key /etc/letsencrypt/live/domaingamekamu.com/privkey.pem;
       
       # Keamanan SSL
       ssl_protocols TLSv1.2 TLSv1.3;
       ssl_prefer_server_ciphers on;
       ssl_ciphers 'ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384';

       charset utf-8;

       location / {
           try_files $uri $uri/ /index.php?$query_string;
       }

       # REVERSING PROXY UNTUK LARAVEL REVERB WEBSOCKET
       location /app/ {
           proxy_pass http://127.0.0.1:8080;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection "Upgrade";
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
           proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
           proxy_set_header X-Forwarded-Proto $scheme;
           proxy_read_timeout 60s;
           proxy_connect_timeout 60s;
       }

       location = /favicon.ico { access_log off; log_not_found off; }
       location = /robots.txt  { access_log off; log_not_found off; }

       error_page 404 /index.php;

       location ~ \.php$ {
           include snippets/fastcgi-php.conf;
           fastcgi_pass unix:/var/run/php/php8.2-fpm.sock; # Sesuaikan dengan versi PHP Anda
           fastcgi_param SCRIPT_FILENAME $realpath_root$fastcgi_script_name;
           include fastcgi_params;
       }

       location ~ /\.(?!well-known).* {
           deny all;
       }
   }
   ```

2. **Aktifkan Konfigurasi & Restart Nginx**:
   ```bash
   ln -s /etc/nginx/sites-available/ldrcinema /etc/nginx/sites-enabled/
   nginx -t
   systemctl restart nginx
   ```

3. **Gunakan Certbot untuk SSL Let's Encrypt**:
   ```bash
   sudo apt install certbot python3-certbot-nginx
   sudo certbot --nginx -d domaingamekamu.com
   ```

---

## 3. Supervisor (Menjaga agar Reverb Tetap Hidup)

Laravel Reverb adalah server WebSocket berbasis PHP loop yang harus terus berjalan di background. Gunakan **Supervisor** untuk memantau dan memulihkannya jika terhenti.

1. **Instal Supervisor**:
   ```bash
   sudo apt install supervisor
   ```

2. **Buat file konfigurasi Reverb** (`/etc/supervisor/conf.d/reverb.conf`):
   ```ini
   [program:reverb]
   process_name=%(program_name)s_%(process_num)02d
   command=php /var/www/ldrcinema/artisan reverb:start --host=127.0.0.1 --port=8080
   autostart=true
   autorestart=true
   user=www-data
   redirect_stderr=true
   stdout_logfile=/var/www/ldrcinema/storage/logs/reverb.log
   stopwaitsecs=3600
   ```

3. **Buat file konfigurasi Queue Worker** (`/etc/supervisor/conf.d/queue.conf` jika menggunakan antrean):
   ```ini
   [program:laravel-worker]
   process_name=%(program_name)s_%(process_num)02d
   command=php /var/www/ldrcinema/artisan queue:work database --sleep=3 --tries=3 --max-time=3600
   autostart=true
   autorestart=true
   stopasgroup=true
   killasgroup=true
   user=www-data
   numprocs=2
   redirect_stderr=true
   stdout_logfile=/var/www/ldrcinema/storage/logs/worker.log
   stopwaitsecs=3600
   ```

4. **Aktifkan & Jalankan Supervisor**:
   ```bash
   sudo supervisorctl reread
   sudo supervisorctl update
   sudo supervisorctl start all
   ```

5. **Verifikasi status**:
   ```bash
   sudo supervisorctl status
   ```

Aplikasi **Virtual Cinema Room LDR** Anda sekarang siap beroperasi dengan WebSocket HTTPS aman, siap menyambungkan video call dan share screen film secara real-time! 🎬🍿✨
