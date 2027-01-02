// Vorlagen für VMs und Apps. Server und Demo lesen dieselbe Liste.
// min: darunter lässt sich die VM nicht anlegen. rec: Vorschlag im Formular. Alles in Kernen und GB.
const vm = (label, user, min, rec, source) => ({ label, user, min, rec, ...source });
const size = (cores, memory, disk) => ({ cores, memory, disk });

export const SYSTEMS = {
  ubuntu2604: vm('Ubuntu 26.04 LTS', 'ubuntu', size(1, 1, 10), size(2, 4, 20), { url: 'https://cloud-images.ubuntu.com/resolute/current/resolute-server-cloudimg-amd64.img' }),
  ubuntu2404: vm('Ubuntu 24.04 LTS', 'ubuntu', size(1, 1, 10), size(2, 4, 20), { url: 'https://cloud-images.ubuntu.com/noble/current/noble-server-cloudimg-amd64.img' }),
  debian13: vm('Debian 13', 'debian', size(1, 1, 10), size(2, 2, 20), { url: 'https://cloud.debian.org/images/cloud/trixie/latest/debian-13-genericcloud-amd64.qcow2' }),
  alma10: vm('AlmaLinux 10', 'almalinux', size(1, 1, 10), size(2, 4, 20), { url: 'https://repo.almalinux.org/almalinux/10/cloud/x86_64/images/AlmaLinux-10-GenericCloud-latest.x86_64.qcow2' }),
  rocky10: vm('Rocky Linux 10', 'rocky', size(1, 1, 10), size(2, 4, 20), { url: 'https://dl.rockylinux.org/pub/rocky/10/images/x86_64/Rocky-10-GenericCloud-Base.latest.x86_64.qcow2' }),
  debian12: vm('Debian 12', 'debian', size(1, 1, 10), size(2, 2, 20), { url: 'https://cloud.debian.org/images/cloud/bookworm/latest/debian-12-genericcloud-amd64.qcow2' }),
  alma9: vm('AlmaLinux 9', 'almalinux', size(1, 1, 10), size(2, 4, 20), { url: 'https://repo.almalinux.org/almalinux/9/cloud/x86_64/images/AlmaLinux-9-GenericCloud-latest.x86_64.qcow2' }),
  rocky9: vm('Rocky Linux 9', 'rocky', size(1, 1, 10), size(2, 4, 20), { url: 'https://dl.rockylinux.org/pub/rocky/9/images/x86_64/Rocky-9-GenericCloud-Base.latest.x86_64.qcow2' }),
  fedora: vm('Fedora (neueste)', 'fedora', size(1, 2, 10), size(2, 4, 20), { resolve: 'fedora' }),
};

// Installations-ISOs: Die neueste Datei wird erst beim Anlegen ermittelt.
const iso = (label, min, rec, isoSize, source) => vm(label, '', min, rec, { isoSize, ...source });
const win = (label, min, rec, resolve) => iso(label, min, rec, 10, { resolve, windows: true });
export const ISOS = {
  win2025: win('Windows Server 2025 (Testversion)', size(2, 4, 40), size(4, 8, 64), 'win2025'),
  win2022: win('Windows Server 2022 (Testversion)', size(2, 4, 40), size(4, 8, 64), 'win2022'),
  win11: win('Windows 11 Enterprise (Testversion)', size(2, 4, 64), size(4, 8, 80), 'win11'),
  'iso-cachyos': iso('CachyOS Desktop', size(2, 4, 30), size(4, 8, 64), 5, { resolve: 'cachyos' }),
  'iso-ubuntu': iso('Ubuntu Desktop 26.04 LTS', size(2, 4, 25), size(4, 8, 64), 8, { resolve: 'ubuntu' }),
  'iso-ubuntu-server': iso('Ubuntu Server 26.04 LTS', size(1, 2, 10), size(2, 4, 32), 5, { resolve: 'ubuntuServer' }),
  'iso-ubuntu2404': iso('Ubuntu Desktop 24.04 LTS', size(2, 4, 25), size(4, 8, 64), 8, { resolve: 'ubuntu2404' }),
  'iso-mint': iso('Linux Mint Cinnamon', size(2, 2, 20), size(4, 4, 64), 5, { resolve: 'mint' }),
  'iso-debian': iso('Debian 13 Installation', size(1, 1, 10), size(2, 4, 32), 2, { resolve: 'debian' }),
  'iso-fedora': iso('Fedora Workstation', size(2, 4, 25), size(4, 8, 64), 5, { resolve: 'fedoraIso' }),
  'iso-opensuse': iso('openSUSE Tumbleweed', size(2, 2, 20), size(4, 4, 64), 8, { url: 'https://download.opensuse.org/tumbleweed/iso/openSUSE-Tumbleweed-DVD-x86_64-Current.iso' }),
  'iso-kali': iso('Kali Linux', size(2, 2, 20), size(4, 4, 50), 6, { resolve: 'kali' }),
  'iso-arch': iso('Arch Linux', size(1, 1, 8), size(2, 4, 32), 3, { url: 'https://geo.mirror.pkgbuild.com/iso/latest/archlinux-x86_64.iso' }),
  'iso-alpine': iso('Alpine Linux', size(1, 1, 2), size(1, 2, 8), 1, { resolve: 'alpine' }),
  'iso-freebsd': iso('FreeBSD', size(1, 1, 8), size(2, 4, 32), 2, { resolve: 'freebsd' }),
};
export const WINDOWS_MIN = size(2, 4, 20);

// Apps. memory in MB, volume in GB. mounts: Unterordner desselben Volumes. side: Zusatzdienste, erreichbar über localhost.
// Leerer Wert in env = beim Anlegen selbst festlegen.
const redis = { name: 'redis', image: 'redis:8', memory: 128 };
const LIO = [['PUID', '1000'], ['PGID', '1000'], ['TZ', 'Europe/Berlin']];
export const APPS = {};
const add = (group, id, label, about, image, port, memory, volumeSize, volumePath, more = {}) => { APPS[id] = { group, label, about, image, port, memory, volumeSize, volumePath, env: [], ...more }; };
const sub = (...list) => ({ mounts: list });

let G = 'Dokumente und Büro';
add(G, 'paperless', 'Paperless-ngx', 'Dokumentenarchiv mit Texterkennung', 'ghcr.io/paperless-ngx/paperless-ngx:latest', 8000, 1024, 20, '', { ...sub(['data', '/usr/src/paperless/data'], ['media', '/usr/src/paperless/media'], ['consume', '/usr/src/paperless/consume'], ['export', '/usr/src/paperless/export']), side: [redis], env: [['PAPERLESS_REDIS', 'redis://localhost:6379'], ['PAPERLESS_ADMIN_USER', 'admin'], ['PAPERLESS_ADMIN_PASSWORD', ''], ['PAPERLESS_SECRET_KEY', ''], ['PAPERLESS_OCR_LANGUAGE', 'deu+eng'], ['PAPERLESS_TIME_ZONE', 'Europe/Berlin']] });
add(G, 'paperlessai', 'Paperless-AI', 'KI sortiert Dokumente, ab Version 4', 'clusterzx/paperless-ai:latest', 3000, 1024, 5, '/app/data');
add(G, 'stirlingpdf', 'Stirling PDF', 'PDFs bearbeiten', 'stirlingtools/stirling-pdf:latest', 8080, 1024, 2, '/configs');
add(G, 'wikijs', 'Wiki.js', 'Wiki', 'lscr.io/linuxserver/wikijs:latest', 3000, 512, 10, '', { ...sub(['config', '/config'], ['data', '/data']), env: LIO });
add(G, 'trilium', 'Trilium Notes', 'Notizen', 'triliumnext/trilium:latest', 8080, 512, 5, '/home/node/trilium-data');
add(G, 'mealie', 'Mealie', 'Rezepte', 'ghcr.io/mealie-recipes/mealie:latest', 9000, 512, 5, '/app/data');
add(G, 'actual', 'Actual Budget', 'Haushaltsbuch', 'actualbudget/actual-server:latest', 5006, 256, 2, '/data');

G = 'Medien';
add(G, 'plex', 'Plex', 'Mediaserver', 'lscr.io/linuxserver/plex:latest', 32400, 2048, 100, '', { ...sub(['config', '/config'], ['tv', '/tv'], ['movies', '/movies']), env: [...LIO, ['VERSION', 'docker']] });
add(G, 'jellyfin', 'Jellyfin', 'Filme und Musik', 'jellyfin/jellyfin:latest', 8096, 2048, 100, '', sub(['config', '/config'], ['media', '/media']));
add(G, 'emby', 'Emby', 'Mediaserver', 'emby/embyserver:latest', 8096, 2048, 100, '', sub(['config', '/config'], ['media', '/mnt/media']));
add(G, 'photoprism', 'PhotoPrism', 'Fotoverwaltung', 'photoprism/photoprism:latest', 2342, 3072, 100, '', { ...sub(['storage', '/photoprism/storage'], ['originals', '/photoprism/originals']), env: [['PHOTOPRISM_ADMIN_PASSWORD', '']] });
add(G, 'navidrome', 'Navidrome', 'Musikserver', 'deluan/navidrome:latest', 4533, 512, 50, '', sub(['data', '/data'], ['music', '/music']));
add(G, 'audiobookshelf', 'Audiobookshelf', 'Hörbücher und Podcasts', 'ghcr.io/advplyr/audiobookshelf:latest', 80, 512, 50, '', sub(['config', '/config'], ['metadata', '/metadata'], ['audiobooks', '/audiobooks']));
add(G, 'calibreweb', 'Calibre-Web', 'E-Books', 'lscr.io/linuxserver/calibre-web:latest', 8083, 512, 20, '', { ...sub(['config', '/config'], ['books', '/books']), env: LIO });
add(G, 'tautulli', 'Tautulli', 'Statistik für Plex', 'lscr.io/linuxserver/tautulli:latest', 8181, 256, 2, '/config', { env: LIO });
add(G, 'seerr', 'Seerr', 'Medienwünsche', 'ghcr.io/seerr-team/seerr:latest', 5055, 512, 2, '/app/config');

G = 'Herunterladen';
for (const [id, label, about, port] of [['sonarr', 'Sonarr', 'Serien verwalten', 8989], ['radarr', 'Radarr', 'Filme verwalten', 7878], ['lidarr', 'Lidarr', 'Musik verwalten', 8686], ['prowlarr', 'Prowlarr', 'Indexer verwalten', 9696], ['bazarr', 'Bazarr', 'Untertitel', 6767]]) add(G, id, label, about, `lscr.io/linuxserver/${id}:latest`, port, 512, 5, '/config', { env: LIO });
add(G, 'qbittorrent', 'qBittorrent', 'Downloads', 'lscr.io/linuxserver/qbittorrent:latest', 8080, 512, 100, '', { ...sub(['config', '/config'], ['downloads', '/downloads']), env: LIO });
add(G, 'sabnzbd', 'SABnzbd', 'Usenet-Downloads', 'lscr.io/linuxserver/sabnzbd:latest', 8080, 512, 100, '', { ...sub(['config', '/config'], ['downloads', '/downloads']), env: LIO });

G = 'Dateien und Zusammenarbeit';
add(G, 'nextcloud', 'Nextcloud', 'Dateien und Kalender', 'nextcloud:stable', 80, 512, 20, '/var/www/html');
add(G, 'syncthing', 'Syncthing', 'Ordner abgleichen', 'syncthing/syncthing:latest', 8384, 256, 20, '/var/syncthing');
add(G, 'filebrowser', 'File Browser', 'Dateien im Browser', 'filebrowser/filebrowser:s6', 80, 128, 20, '', sub(['srv', '/srv'], ['database', '/database'], ['config', '/config']));
add(G, 'vaultwarden', 'Vaultwarden', 'Passwörter, braucht HTTPS', 'vaultwarden/server:latest', 80, 256, 2, '/data');
add(G, 'freshrss', 'FreshRSS', 'Nachrichten-Feeds', 'freshrss/freshrss:latest', 80, 256, 2, '/var/www/FreshRSS/data');

G = 'Netzwerk und Überwachung';
add(G, 'uptime', 'Uptime Kuma', 'Überwachung', 'louislam/uptime-kuma:2', 3001, 256, 2, '/app/data');
add(G, 'grafana', 'Grafana', 'Diagramme', 'grafana/grafana:latest', 3000, 256, 5, '/var/lib/grafana');
add(G, 'prometheus', 'Prometheus', 'Messwerte sammeln', 'prom/prometheus:latest', 9090, 512, 20, '/prometheus');
add(G, 'influxdb', 'InfluxDB', 'Zeitreihen-Datenbank', 'influxdb:2', 8086, 512, 20, '/var/lib/influxdb2');
add(G, 'adguard', 'AdGuard Home', 'Werbefilter per DNS', 'adguard/adguardhome:latest', 3000, 256, 2, '', sub(['work', '/opt/adguardhome/work'], ['conf', '/opt/adguardhome/conf']));
add(G, 'npm', 'Nginx Proxy Manager', 'Weiterleitung mit HTTPS', 'jc21/nginx-proxy-manager:latest', 81, 512, 2, '', sub(['data', '/data'], ['letsencrypt', '/etc/letsencrypt']));
add(G, 'nginx', 'nginx', 'Webserver', 'nginx:stable', 80, 128, '', '');
add(G, 'unifi', 'UniFi Network', 'Braucht eine eigene MongoDB', 'lscr.io/linuxserver/unifi-network-application:latest', 8443, 2048, 5, '/config', { env: [...LIO, ['MONGO_HOST', ''], ['MONGO_USER', ''], ['MONGO_PASS', ''], ['MONGO_DBNAME', 'unifi']] });

G = 'Smart Home und KI';
add(G, 'homeassistant', 'Home Assistant', 'Hausautomation', 'ghcr.io/home-assistant/home-assistant:stable', 8123, 1024, 10, '/config');
add(G, 'nodered', 'Node-RED', 'Abläufe bauen', 'nodered/node-red:latest', 1880, 512, 2, '/data');
add(G, 'mosquitto', 'Mosquitto', 'MQTT-Broker', 'eclipse-mosquitto:2', 1883, 128, 1, '/mosquitto/data');
add(G, 'n8n', 'n8n', 'Automatisierung', 'n8nio/n8n:latest', 5678, 1024, 5, '/home/node/.n8n');
add(G, 'ollama', 'Ollama', 'KI-Modelle lokal', 'ollama/ollama:latest', 11434, 8192, 50, '/root/.ollama');
add(G, 'openwebui', 'Open WebUI', 'Chat-Oberfläche für Ollama', 'ghcr.io/open-webui/open-webui:main', 8080, 2048, 10, '/app/backend/data', { env: [['OLLAMA_BASE_URL', '']] });

G = 'Entwicklung und Datenbanken';
add(G, 'gitea', 'Gitea', 'Git-Server', 'gitea/gitea:latest', 3000, 512, 10, '/data');
add(G, 'codeserver', 'code-server', 'VS Code im Browser', 'lscr.io/linuxserver/code-server:latest', 8443, 1024, 10, '/config', { env: [...LIO, ['PASSWORD', '']] });
add(G, 'postgres', 'PostgreSQL 18', 'Datenbank', 'postgres:18', 5432, 512, 10, '/var/lib/postgresql', { env: [['POSTGRES_PASSWORD', '']] });
add(G, 'mariadb', 'MariaDB', 'Datenbank', 'mariadb:lts', 3306, 512, 10, '/var/lib/mysql', { env: [['MARIADB_ROOT_PASSWORD', '']] });
add(G, 'mongodb', 'MongoDB', 'Dokumentdatenbank', 'mongo:8', 27017, 1024, 10, '/data/db');
add(G, 'redis', 'Redis', 'Schneller Zwischenspeicher', 'redis:8', 6379, 128, 1, '/data');
