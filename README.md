# Discord Music Panel Bot

Nowoczesny bot Discord do odtwarzania muzyki z YouTube, playlist YouTube i radia internetowego, z panelem WWW do sterowania, zarządzania playlistami i konfiguracji kanałów.

## Funkcje

- odtwarzanie muzyki z YouTube,
- obsługa publicznych playlist YouTube,
- odtwarzanie radia internetowego z bezpośrednich URL streamów,
- panel WWW do sterowania botem,
- logowanie przez Discord,
- zapisywane playlisty muzyczne i radiowe,
- wybór domyślnego kanału głosowego dla panelu,
- wybór kanału tekstowego dla wiadomości „Teraz gra”,
- embedy z informacją o aktualnie odtwarzanym utworze lub radiu,
- sterowanie kolejką, pauzą, wznowieniem, pomijaniem i głośnością.

## Jak to działa

Bot używa:

- **discord.js** do komunikacji z API Discord,
- **@discordjs/voice** do połączeń głosowych,
- **Moonlink.js** jako klienta Lavalink,
- **Lavalink** jako backendu audio dla YouTube i kolejek,
- **Express** do panelu WWW,
- **FFmpeg** do radia internetowego i przetwarzania audio.

## Wymagania

Przed uruchomieniem przygotuj:

- **Node.js 22.12.0 lub nowszy**,  
- **npm**,  
- **FFmpeg**,  
- działający serwer **Lavalink**,  
- aplikację bota w **Discord Developer Portal**.

## Instalacja

### 1. Sklonuj repozytorium

```bash
git clone https://github.com/nowehity97/discord-music-bot-youtube-radio-panel
cd discord-music-bot-youtube-radio-panel
```

### 2. Zainstaluj zależności

```bash
npm install
```

### 3. Skopiuj konfigurację

```bash
cp .env.example .env
```

### 4. Uzupełnij plik `.env`

Przykład:

```env
DISCORD_TOKEN=twoj_token_bota
DISCORD_CLIENT_ID=twoj_client_id
DISCORD_CLIENT_SECRET=twoj_client_secret
DISCORD_REDIRECT_URI=http://localhost:3000/auth/callback
SESSION_SECRET=losowy_bardzo_dlugi_klucz
PORT=3000

LAVALINK_HOST=lavalink.example.com
LAVALINK_PORT=2333
LAVALINK_PASSWORD=youshallnotpass
LAVALINK_IDENTIFIER=main-node
LAVALINK_SECURE=false
```

## Opis konfiguracji `.env`

### Discord

- `DISCORD_TOKEN` – token bota z Discord Developer Portal,
- `DISCORD_CLIENT_ID` – ID aplikacji Discord,
- `DISCORD_CLIENT_SECRET` – sekret OAuth2 aplikacji,
- `DISCORD_REDIRECT_URI` – adres powrotu po logowaniu przez Discord,
- `SESSION_SECRET` – sekret sesji panelu WWW,
- `PORT` – port, na którym działa panel WWW.

### Lavalink

- `LAVALINK_HOST` – host lub IP serwera Lavalink,
- `LAVALINK_PORT` – port serwera Lavalink,
- `LAVALINK_PASSWORD` – hasło serwera Lavalink,
- `LAVALINK_IDENTIFIER` – własna nazwa noda Lavalink w bocie,
- `LAVALINK_SECURE` – `true` dla SSL/TLS, `false` dla zwykłego połączenia.

## Rejestracja komend Discord

Po pierwszej konfiguracji uruchom:

```bash
npm run deploy:commands
```

## Start bota

```bash
npm start
```

Po uruchomieniu:

- bot połączy się z Discordem,
- panel WWW będzie dostępny pod adresem z `PORT`, zwykle `http://localhost:3000`,
- po zalogowaniu przez Discord będzie można sterować odtwarzaniem z poziomu przeglądarki.

## Konfiguracja aplikacji Discord

W **Discord Developer Portal** ustaw:

### OAuth2 Redirect URL

Dodaj dokładnie ten sam adres, który wpisujesz w `.env`:

```text
http://localhost:3000/auth/callback
```

Jeśli panel działa pod inną domeną lub portem, wpisz tam własny adres.

### Intents

Włącz tylko to, czego potrzebujesz w projekcie. Najczęściej:

- `Guilds`
- `Guild Voice States`

## Konfiguracja kanałów w panelu

W panelu możesz ustawić:

- **kanał głosowy panelu** – gdzie bot ma dołączać przy odtwarzaniu z panelu,
- **kanał tekstowy ogłoszeń** – gdzie mają trafiać wiadomości „Teraz gra”.

## Funkcje panelu WWW

### Teraz gra

- aktualnie odtwarzany utwór lub radio,
- okładka,
- długość utworu,
- pasek postępu,
- kolejka,
- szybkie sterowanie.

### YouTube i radio

- wklejenie linku YouTube,
- wklejenie linku playlisty YouTube,
- wyszukiwanie po frazie,
- uruchamianie radia z URL streamu.

### Playlisty muzyczne

- tworzenie playlist,
- zapisywanie pojedynczych pozycji,
- zapisywanie linków do YouTube,
- uruchamianie zapisanych list z panelu.

### Playlisty radiowe

- tworzenie playlist stacji,
- zapisywanie własnych stacji,
- szybki start zapisanych streamów.

## Publiczne serwery Lavalink

Jeśli nie chcesz stawiać własnego Lavalinka, możesz skorzystać z publicznych list serwerów.

### Lista serwerów Non-SSL

- https://lavalink.darrennathanael.com/NoSSL/Lavalink-NonSSL/

Przed użyciem sprawdź:

- host,
- port,
- password,
- czy serwer wymaga SSL,
- czy serwer jest aktualnie online.

### Przykład konfiguracji publicznego noda

```env
LAVALINK_HOST=example.host
LAVALINK_PORT=2333
LAVALINK_PASSWORD=youshallnotpass
LAVALINK_IDENTIFIER=public-node
LAVALINK_SECURE=false
```

## Rozwiązywanie problemów

### Bot nie łączy się z Lavalink

Sprawdź:

- czy `LAVALINK_HOST` jest poprawny,
- czy `LAVALINK_PORT` jest poprawny,
- czy hasło w `LAVALINK_PASSWORD` zgadza się z serwerem,
- czy `LAVALINK_SECURE` ma dobrą wartość,
- czy serwer Lavalink działa i odpowiada.

### Panel nie startuje

Jeśli pojawi się błąd `EADDRINUSE`, port jest już zajęty. Zmień `PORT` w `.env` albo wyłącz proces używający tego portu.

### YouTube działa, ale playlista nie

- upewnij się, że playlista jest **publiczna**,  
- niektóre zewnętrzne nody Lavalink mogą mieć ograniczenia lub błędy po stronie źródła YouTube.

### Radio nie działa

Sprawdź, czy URL prowadzi bezpośrednio do strumienia audio, np. `.mp3`, `.aac`, `.ogg` albo prawdziwego streamu HTTP.

## Autor

Projekt przygotowany jako bot muzyczny Discord z panelem WWW, obsługą Lavalink i playlistami YouTube/radiowymi.

## Wygląd bota

Wygląd wiadomości youtube dodany przez panel 
<br>
<br>
![header image](https://i.ibb.co/pqLv1k2/image.png)
<br>
Wygląd wiadomości radio dodany przez panel 
<br>
<br>
![header image](https://i.ibb.co/RGpGNFvR/image.png)
<br>
<br>
Wygląd wiadomości play dodany przez slash cmd 
<br>
<br>
![header image](https://i.ibb.co/QRSXnZM/image.png)
<br>
<br>
Wygląd wiadomości kolejka przez slash cmd 
<br>
<br>
![header image](https://i.ibb.co/tMQq0RPd/image.png)
<br>
<br>

## Wygląd panelu
Logowanie
<br>
<br>
![header image](https://cdn.wiedzminpolska.xyz/images/69b57b0e3f422.png)
<br>
Po zalogowaniu się 
<br>
<br>
![header image](https://cdn.wiedzminpolska.xyz/images/69b57bbe5145c.png)
<br>
<br>
Wygląd playlisty
<br>
<br>
![header image](https://cdn.wiedzminpolska.xyz/images/69b57c4b053d8.png)
<br>
<br>
Tworzenie playlist i zarządzanie kanałami
<br>
<br>
![header image](https://cdn.wiedzminpolska.xyz/images/69b57ca5ecc09.png)
<br>
<br>
