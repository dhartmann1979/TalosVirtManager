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
  fedora: vm('Fedora (neueste)', 'fedora', size(1, 2, 10), size(2, 4, 20), { resolve: 'fedora' }),
};

// Installations-ISOs: Die neueste Datei wird erst beim Anlegen ermittelt.
export const ISOS = {
  'iso-ubuntu': vm('Ubuntu Desktop 26.04 LTS', '', size(2, 4, 25), size(4, 8, 64), { resolve: 'ubuntu', isoSize: 8 }),
  'iso-debian': vm('Debian 13 Installation', '', size(1, 1, 10), size(2, 4, 32), { resolve: 'debian', isoSize: 2 }),
  'iso-arch': vm('Arch Linux', '', size(1, 1, 8), size(2, 4, 32), { url: 'https://geo.mirror.pkgbuild.com/iso/latest/archlinux-x86_64.iso', isoSize: 3 }),
  'iso-alpine': vm('Alpine Linux', '', size(1, 1, 2), size(1, 2, 8), { resolve: 'alpine', isoSize: 1 }),
};
export const WINDOWS_MIN = size(2, 4, 20);

const app = (label, about, image, port, memory, volumeSize, volumePath, env = []) => ({ label, about, image, port, memory, volumeSize, volumePath, env });
export const APPS = {
  nginx: app('nginx', 'Webserver', 'nginx:stable', 80, 128, '', ''),
  nextcloud: app('Nextcloud', 'Dateien und Kalender', 'nextcloud:stable', 80, 512, 20, '/var/www/html'),
  vaultwarden: app('Vaultwarden', 'Passwörter', 'vaultwarden/server:latest', 80, 256, 2, '/data'),
  uptime: app('Uptime Kuma', 'Überwachung', 'louislam/uptime-kuma:2', 3001, 256, 2, '/app/data'),
  grafana: app('Grafana', 'Diagramme', 'grafana/grafana:latest', 3000, 256, 5, '/var/lib/grafana'),
  jellyfin: app('Jellyfin', 'Filme und Musik', 'jellyfin/jellyfin:latest', 8096, 2048, 50, '/config'),
  gitea: app('Gitea', 'Git-Server', 'gitea/gitea:latest', 3000, 512, 10, '/data'),
  homeassistant: app('Home Assistant', 'Hausautomation', 'ghcr.io/home-assistant/home-assistant:stable', 8123, 1024, 10, '/config'),
  postgres: app('PostgreSQL 18', 'Datenbank', 'postgres:18', 5432, 512, 10, '/var/lib/postgresql', [['POSTGRES_PASSWORD', '']]),
  mariadb: app('MariaDB', 'Datenbank', 'mariadb:lts', 3306, 512, 10, '/var/lib/mysql', [['MARIADB_ROOT_PASSWORD', '']]),
};
