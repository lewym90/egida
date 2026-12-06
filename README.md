# EGIDA – Twoje centrum bezpieczeństwa

Darmowa, nieoficjalna aplikacja PWA (bez reklam, konta i sprzedaży danych). Opis projektu: `EGIDA-KOMPLET.md` (w projekcie Claude).

## Co jest w tej wersji (etap 1 / MVP)
Start i zgody · Pulpit z wyborem województwa · Alerty (z gałęzi `data`, odświeżanej przez serwer) · Poradnik „Co robić” · Pierwsza pomoc z metronomem RKO · Plecak i zapasy · Test gotowości · Ustawienia · Źródła i licencje · tryb offline (service worker) · wersja na komputer.
**Jeszcze nie ma:** Mapy, Schronów, NEPTUN, Planu rodziny (patrz „Etap 2” poniżej). Powiadomienia w aplikacji (push) NIE powstaną: ostrzeżenia idą tylko przez Telegram.

## Uruchomienie lokalne
```bash
python3 -m http.server 8000     # w tym folderze, potem http://localhost:8000
```

## Publikacja na GitHub Pages (prosta metoda, bez Actions)
1. Nowe, osobne repozytorium `egida` (publiczne). Nie dotyka żadnego innego repozytorium.
2. Wgraj zawartość folderu na gałąź `main`.
3. Settings → Pages → Source: **Deploy from a branch**, Branch: `main`, folder `/ (root)`, Save.
4. Adres: `https://lewym90.github.io/egida/` (wszystkie ścieżki są względne).
(Plik `.github/workflows/pages.yml` to wariant dla zaawansowanych – kontrola składni i treści przed publikacją; nie jest potrzebny na start.)

## Komunikaty RSO i Telegram (VPS)
```bash
cd server && npm install
node poll.mjs --dump    # PIERWSZE URUCHOMIENIE: pokaże prawdziwą strukturę XML z RSO; dopasuj FIELD_MAP w rso.mjs
node poll.mjs           # zapisuje ../data/alerts.json
```
Zmienne środowiskowe: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHANNELS` (JSON, np. `{"mazowieckie":"@egida_mazowieckie"}`), opcjonalnie `TELEGRAM_TYPES` (domyślnie `rcb,pogoda,woda`), `APP_URL`.
Na serwerze: `bash server/install.sh` (osobny użytkownik `egida`, folder `/opt/egida`), potem `bash server/install.sh --cron`. `run.sh` co 5 min pobiera RSO, a przy zmianie (lub co ≥25 min) wypycha `alerts.json` na gałąź `data` (jeden nadpisywany commit; nie uruchamia budowania GitHub Pages).
Bez tokenu skrypt działa „na sucho”: zapisuje dane, niczego nie wysyła. Przy pierwszym uruchomieniu nie wysyła historii na kanały.

## Zasady, które pilnuje kod
- Brak świeżych danych ⇒ aplikacja NIE pokazuje „brak komunikatów”, tylko „Brak aktualnych danych” (próg: `staleAfterMin` w `js/config.js`).
- Komunikaty z zewnątrz są zawsze escapowane; adresy inne niż http(s) są odrzucane.
- Czcionki hostowane lokalnie (nic nie jest ładowane z Google).
- Licznik odwiedzin (GoatCounter) jest zawsze włączony i nie pyta o zgodę (zlicza tylko otwarcia strony; bez cookies, identyfikatorów i zapisywania IP). Bez adresu w `goatcounter` w `js/config.js` nic nie zlicza.
- Treści (`js/content.js`) mają pole `reviewed` z datą ostatniego przeglądu (12.10.2026). `node scripts/check-content.mjs --strict` blokuje publikację bez daty lub z datą starszą niż 12 miesięcy. Przy zmianie treści ustaw nową datę.

## Etap 2 (jest): mapa, schrony, obiekty przy granicy
- **Mapa** (`#/mapa`): Leaflet 1.9.4 (lokalnie, ładowany dopiero na tym ekranie). Podkłady: OSM, OpenTopoMap (teren), EOX Sentinel-2 (satelita) – adresy w `js/config.js` (`tiles`). Domyślny OSM nadaje się tylko do małego ruchu – przed premierą wymień na własnego dostawcę.
- **Schrony** (`#/schrony`, podgląd z wymyślonymi danymi: `#/schrony/demo`): lista najbliższych wg odległości z czasem pieszo, mini-mapa, blok „Jak wejść”, przyciski Pieszo/Autem, filtry, własne miejsca (tylko w telefonie). Dane: **Rejestr Punktów Schronienia (MSWiA / PSP, ok. 86 tys. punktów)** – oficjalny pakiet `/api/shelters/dataset/…` używany przez aplikację gdziesieukryc.pl do pracy offline (robots.txt: `Allow: /`). Serwer (`server/psp-sync.mjs`, wywoływany z `run.sh` co ~6 h) sprawdza manifest i pobiera pakiet tylko przy nowej wersji, dzieli go na kafelki 0,2°×0,3° i publikuje na gałąź `data` (`psp/`). Telefon pobiera tylko 9 kafelków wokół siebie i cache'uje je offline. Uzupełniająco `shelters.json` z OpenStreetMap (`server/shelters-sync.mjs`) – wpisy OSM z opisem wejścia wygrywają z punktem PSP w promieniu 30 m. **Gdy serwer PSP odpowiada 403 (ochrona przed botami) – import ręczny:** w przeglądarce otwórz `gdziesieukryc.pl/api/shelters/dataset/manifest`, odczytaj `version`, otwórz `gdziesieukryc.pl/api/shelters/dataset/<version>` i zapisz stronę (Ctrl+S) jako `dataset.json`; wgraj plik na serwer do `/tmp` i uruchom `psp-sync.mjs --file /tmp/dataset.json` z `PSP_OUT=/opt/egida/data-repo/psp`. Rejestr nie zawiera opisów „jak wejść”, tylko adres i dostępność; tak to pokazujemy.
- **Obiekty znad Ukrainy** (NEPTUN, poziom 2 = nieoficjalne): domyślnie wyłączone, włączane zgodą użytkownika (przeglądarka łączy się wtedy bezpośrednio z neptun.in.ua). Wyłącznik awaryjny: `neptun.enabled=false` w `js/config.js`. Podgląd z wymyślonymi danymi: `#/mapa/demo`.
- Ocena toru: tylko dla dronów i tylko przy świeżych danych; przy braku danych zawsze „Brak aktualnych danych”.
- **Testy**: `npm test` (logika) oraz scenariusze przeglądarkowe Playwright (poza repozytorium).
- **Dziennik NEPTUN na serwerze (tryb cichy)**: `node server/neptun-log.mjs --dump` pokazuje prawdziwy format; `bash server/install.sh --neptun-cron` włącza zapis co minutę do `/opt/egida/neptun-log/`, `--neptun-uncron` wyłącza.

## Wersja 14: tryb zagrożenia, plan rodziny, granice województw, strażnik
- **Wersja aplikacji**: `js/version.js` (`APP_VERSION`) + `VERSION` w `sw.js` – zawsze podnoś razem. Widać ją w Ustawieniach („EGIDA v14 · pamięć offline egida-v14”). Paczki nazywamy `egida-vNN.zip`.
- **Ekrany**: Tryb zagrożenia (`#/zagrozenie`), Plan rodziny + karty ICE + „Jestem bezpieczny” (`#/plan-rodziny`), Ważne miejsca (`#/miejsca`), Polityka prywatności (`#/prywatnosc`), wydruki (plan, plecak, instrukcje), wyszukiwanie i udostępnianie w Alertach, import kopii danych i „Odśwież aplikację” w Ustawieniach. Dane osobiste zostają tylko w telefonie (`js/personal.js`, `js/screens2.js`).
- **Granice województw (GPS)**: uproszczone PRG/GUGiK (`js/regions-data.js`, generowane `node scripts/build-regions.mjs`). Przy granicy (<10 km) aplikacja ostrzega, że województwo trzeba sprawdzić.
- **Satelita**: EOX z `referrerPolicy: "no-referrer"`; diagnostyka kafelków: `#/mapa/diag`.
- **Telegram wg wagi** (`server/tg-policy.mjs`): wysyła zagrożenia, ostrzeżenia i odwołania; podgląd bez wysyłki: `node server/poll.mjs --preview-tg 24`; stary tryb: `TELEGRAM_POLICY=legacy`.
- **Strażnik** (`server/watchdog.mjs`): alarm na Telegram przy awarii pobierania komunikatów. `node server/tg-admin-id.mjs` pokazuje `ADMIN_CHAT_ID` (po wpisaniu w `.env`), `bash server/install.sh --watchdog-cron` włącza (co 10 min), `--watchdog-uncron` wyłącza, `node server/watchdog.mjs --status` pokazuje stan. Nie wykryje awarii całego VPS (potrzebny monitoring zewnętrzny).

## Wersja 16: czas dotarcia, cieniowanie obwodów, raport typów NEPTUN
- **Szacowanie prędkości** (`estimateMotion`, `ThreatStore.trackMotion` w `js/neptun.js`): NEPTUN nie podaje prędkości, więc aplikacja liczy ją z przesunięcia kolejnych potwierdzonych pozycji (dokładność ≤ 6 km, przesunięcie ≥ 3 km i większe od niepewności pozycji, kierunek zgodny z kursem ±50°). Wynik jest oznaczony „(szacunek)” i służy tylko do wyświetlania toru oraz „do granicy Polski w tym tempie ok. N min”. Nie wszczyna alarmu i nie wpływa na powiadomienia Telegram (obserwator na serwerze nie trzyma historii pozycji).
- **Cieniowanie obwodów z alarmem w Ukrainie** (`js/ua-shade.js`, granice `js/ua-oblasts.js` generowane `node scripts/build-ua-oblasts.mjs <ne_10m_admin_1_states_provinces.geojson>` z Natural Earth): cały obwód zacieniowany mocniej, obwód z alarmem tylko w części rejonów lżej i przerywaną linią (granic rejonów nie mamy). Krym i Sewastopol nie są cieniowane (brak w Natural Earth). Przełącznik w panelu mapy.
- **Raport `neptun-seen.json`** (gałąź `data`, `server/neptun-seen.mjs`): zapis wszystkich widzianych typów obiektów, pól, wartości pól wyliczeniowych oraz pierwszych próbek rzadkich rekordów (z `trail`, z prędkością, grupowych…). Zasilają go obserwator (co 10 s) i sonda; plik tylko rośnie. Surowy plik na serwerze: `/opt/egida/neptun-seen.json`.

## Dalej
Alerty poziomu 2 z torem po weryfikacji formatu NEPTUN, zatwierdzenie treści (`reviewed`), zewnętrzny monitoring VPS.

## v17 – „Wiadomości z regionu i kraju” (wiadomości z oficjalnych źródeł)
- Serwer (`server/news-sync.mjs`, co ~15 min z `run.sh`) czyta aktualności Policji (KGP + 16 komend wojewódzkich, kanały RSS wyszukiwane na stronach jednostek), MEN, RCB, urzędów wojewódzkich i kuratoriów (`server/news-sources.mjs`), filtruje po słowach kluczowych bezpieczeństwa i zapisuje `news.json` oraz raport `news-report.json` na gałąź `data`.
- Nic nie jest zatwierdzane ręcznie. Każdy wpis ma źródło i link do oryginału. Źródło odpowiadające kodem innym niż 200 jest pomijane (nic nie omijamy).
- Aplikacja: karta „Wiadomości z regionu i kraju” na Pulpicie (3 najnowsze dla Twojego województwa + ogólnopolskie) i ekran `#/wazne`. Po 3 h bez odświeżenia: „Brak aktualnych danych”.
- Dodanie źródła: jeden wpis w `server/news-sources.mjs`; co działa, widać w `news-report.json` na gałęzi `data`.

### v18 – dopiski do wiadomości
- Utrudnienia na drogach krajowych (GDDKiA, oficjalny plik XML: zdarzenia i zamknięcia) pokazują się w bloku „Dobrze wiedzieć” na Pulpicie dla Twojego województwa, nie na liście wiadomości.
- Doniesienia medialne: po jednej regionalnej rozgłośni publicznej na województwo (`server/news-sources.mjs`, lista RADIO). Tylko tytuł + link, oznaczone „doniesienie medialne”, filtr: poważne zdarzenia (bez sportu, kultury i rozmów). Serwer czyta robots.txt rozgłośni i pomija źródło, jeśli zabrania pobierania. Które rozgłośnie działają, widać w `news-report.json`.
- Wiadomości z kraju, z komend wojewódzkich i z mediów są deduplikowane po tytule (wygrywa źródło oficjalne).

## Wersja 19: logo, filtr lokalizacji doniesień, rozbudowa treści
- Logo: zielona tarcza z literą „E” (ikony PWA, favicon, nagłówek, ekran powitalny).
- Doniesienia medialne z rozgłośni radiowych są filtrowane po lokalizacji (`server/news-places.mjs`): tytuł musi dotyczyć wskazanego województwa.
- Pierwsza pomoc: ok. 35 instrukcji w pięciu grupach (zagrożenie życia, nagłe choroby, urazy, zatrucia i środowisko, gdy system nie działa).
- Poradnik „Co robić”: 24 instrukcje w trzech grupach (zagrożenia, brak prądu i awarie, informacje i oszustwa).
- Plecak: dłuższe listy, nowa zakładka „Rodzina” (plan rodzinny).
- `npm test` obejmuje `scripts/test-v19.mjs`.

## Wersja 20: zagrożenia ogólnopolskie i poprawione źródła radiowe
- Wpis z radia regionalnego bez wskazanej miejscowości jest odrzucany, chyba że opisuje poważne zagrożenie bezpieczeństwa w Polsce (zamach, planowany atak, terroryzm…). Wtedy trafia do województwa z tekstu, a bez miejsca do „Cała Polska”. Zdarzenia zagraniczne odpadają.
- Poprawione adresy: Radio Opole, Radio Olsztyn, Radio Szczecin. Wyłączone (brak kanału): Radio Zachód, Radio Katowice, Radio dla Ciebie.

## Wersja 21: wszystkie województwa mają „Doniesienia medialne” i Urząd Wojewódzki
- Rozgłośnie bez kanału RSS (Wrocław, Bydgoszcz/Toruń PiK, Kraków, Poznań, Katowice) są czytane ze stron (wzorzec adresów artykułów, robots.txt respektowany). Datą wpisu jest pierwsze zobaczenie go przez serwer (`news-seen.json`).
- Radio Białystok zabrania pobierania, Radio Zachód straciło domenę, a Mazowsze nie ma regionalnej rozgłośni: te województwa mają Urząd Wojewódzki. Urzędy wojewódzkie dodano dla wszystkich 16 województw.
- Filtr mediów: „zamach na premiera” nie jest już mylony z premierą teatralną.

## Wersja 22: ta sama wiadomość nigdy dwa razy
- `js/similar.js`: rozpoznawanie tej samej sprawy podanej innymi słowami (rdzenie 5 liter, udział wspólnych słów).
- Komunikaty RSO: podobne komunikaty z tego samego województwa (do 10 dni różnicy) są jedną pozycją „N komunikatów” (np. „Ćwiczenie Syrena” i „Ćwiczenia Syrena-26”).
- Wiadomości: ta sama sprawa z kilku źródeł pokazuje się raz, wygrywa źródło oficjalne; to samo robi serwer w `news.json`.
- RKO: ocena oddechu do 10 s (2–3 spokojne oddechy u dorosłego, co najmniej 2 u dziecka, oddech agonalny = brak oddechu), pełne puszczenie klatki między uciśnięciami. Metronom 100/min z precyzyjnym odmierzaniem czasu; dioda świeci przy ucisku i gaśnie przy puszczaniu; sygnał jako plik audio (działa przy włączonym trybie cichym iPhone'a).

## Wersja 23: więcej bieżących wiadomości (3 warstwy) i naprawa ucinania listy
- **Naprawa:** w v21/v22 końcowy zapis `news.json` ucinał całość do 15 wpisów (policja, urzędy, MEN i RCB znikały). Teraz listy źródeł scalane są jednym przebiegiem; test pilnuje tego.
- **Warstwa 1 – uznane media ogólnopolskie (RSS):** Polsat News, TVN24, RMF24, Radio ZET, Interia, TVP Info, Polskie Radio 24, Info112. Pokazujemy wyłącznie nagłówek, nazwę źródła i link („doniesienie medialne”). Województwo wynika z nazwy miejscowości/regionu w tytule; zagrożenie krajowe bez miejsca (np. zamach) trafia do wszystkich. Adresy kanałów to kandydaci (pierwszy działający wygrywa); robots.txt jest respektowany, a o działaniu decyduje `news-report.json`.
- **Lublin112** (Lubelskie): jak radio, ale wiadomości „z kraju” odpadają, chyba że to zagrożenie w Polsce.
- **Warstwa 2 – szybszy obieg:** doniesienia medialne odświeżane co ~5 min (`node news-sync.mjs --fast`), pozostałe źródła co ~14 min.
- **Warstwa 3 – Straż Pożarna:** 16 komend wojewódzkich PSP (gov.pl/web/kwpsp-<miasto>/aktualnosci).
- Poprawka lokalizacji: „walczą” nie jest już Wałczem, a „z łodzi” (mała litera) nie jest Łodzią.

## Wersja 24: dolny pasek na telefonie stoi w miejscu
- Na telefonie przewija się panel aplikacji (`.shell`), a nie cała strona, więc nie da się już „wyciągnąć” pustego obszaru pod dolnym paskiem (iOS odbijał stronę razem z paskiem). Na komputerze bez zmian; wydruk bez zmian.
- **Mapa obiektów (NEPTUN): ślad i szacunek.** Obok ostatniej zgłoszonej pozycji rysujemy przebytą drogę (punkty z API i z kolejnych odczytów, godzina po dotknięciu kropki). Dla dronów z kursem, ale bez prędkości, pokazujemy osobny znacznik „≈ teraz (szacunek)”: ostatnie zgłoszenie przesunięte wzdłuż kursu o typową prędkość (dron 180 km/h, rozpoznawczy 120 km/h), tylko dla zgłoszeń od 30 s do 10 min, bez rakiet i bomb. Szacunek służy wyłącznie do wyświetlania; oceny i powiadomienia go nie używają.
- **Źródła wiadomości:** Radio Opole (adresy względne w RSS), wyszukiwanie kanału na stronach Radia ZET i TVP Info, rezerwowe adresy KW PSP (np. Katowice `/wiadomosci`), usunięty Polskie Radio 24 (robots.txt zabrania pobierania).

## Wersja 25: ostrzejsze filtry wiadomości
- Odpadają „burze” w przenośni (np. „burza po wyborach”), polityka (wybory, koalicje, sondaże), wyroki i procesy, zawody, fora, remonty. Prawdziwe burze i zdarzenia zostają.
- Źródła oficjalne: odpadają inwestycje, nagrody, szkolenia akademickie, briefingi, kampanie społeczne, technologie kosmiczne i energetyczne (chyba że dotyczą ochrony ludności, schronów, ostrzeżeń). RCB używa filtra bezpieczeństwa zamiast „wszystko”.
- Radio ZET i TVP Info usunięte (brak jawnego kanału RSS).
- Do filtra bezpieczeństwa doszły: kryzys, wypadek, karambol, zabójstwo, napad, porwanie, zaginięcie.

## Wersja 26
- Treści (pierwsza pomoc, Co robić, plecak, tryb zagrożenia, polityka prywatności) mają datę przeglądu 12.10.2026; usunięto komunikaty „oczekuje na zatwierdzenie” i „wersja robocza”.
- Licznik odwiedzin zawsze włączony (bez przełączników i bez pytania o zgodę); kod GoatCounter „egida” jest wpisany w `goatcounter` w `js/config.js`.
- **Nowe nazwy zakładek:** „Mapa” → **Zagrożenia** (ekran „Mapa zagrożeń”), „Schrony” → **W pobliżu** (ekran „Pomoc w pobliżu”). Adresy `#/mapa` i `#/schrony` bez zmian.
- **Pomoc w pobliżu:** filtry **Schrony**, **Moje miejsca**, **Defibrylatory AED**, **Szpitale** (zamiast „Wszystkie / Z opisem wejścia / Moje miejsca / Do 10 min”). Adresy `#/schrony/aed` i `#/schrony/szpitale` otwierają od razu dany filtr (linki z ekranu Pierwsza pomoc i Trybu zagrożenia). Lista z odległością i czasem dojścia, opis miejsca w budynku (np. „przy recepcji”), dostępność, godziny, data kontroli, telefon szpitala; mapa z oznaczeniami (AED czerwone kropki od zoomu 12, szpitale fioletowy znacznik od zoomu 8).
- **v28 – Pomoc w pobliżu, wersja końcowa układu:** kolejność filtrów Schrony | Defibrylatory AED | Szpitale | Moje miejsca; pozycja zawsze z GPS (wysoka dokładność, mapa jedzie za kropką, dopóki jej nie przesuwasz; lista 5 najbliższych odświeża się na bieżąco we wszystkich zakładkach), ręczne wskazywanie pozycji usunięte. Karty AED i szpitali jak przy schronach: tytuł = adres (AED) / nazwa (szpital), szara plakietka = rodzaj obiektu („Szkoła – SP 5”) lub „Szpital z SOR”, obok dostęp/godziny/telefon; opis miejsca w niebieskiej ramce bez nagłówka. Serwer: `server/medical-addr.mjs` + `medical-addr-lib.mjs` (co ~2 h, w tle, z blokadą `medical.lock`) uzupełnia adres i rodzaj obiektu z OSM (budynek zawierający punkt; najbliższy adres ≤ 40 m dla AED, ≤ 120 m dla szpitali; rezerwa: Nominatim, do 400 zapytań na przebieg, 1/s), pamięć w `/opt/egida/addr-cache.json`, punkty bez wyniku ponawiane po 14 dniach; wiersze AED mają pola [13] obiekt, [14] odległość adresu, szpitale [7]. Adres z sąsiedniego budynku oznaczamy „adres orientacyjny”.
- **v27 – poprawki ekranu „Pomoc w pobliżu”:** etykieta (popup) punktu nie znika (znaczniki są utrzymywane różnicowo, a kliknięcie punktu nie „przebija” się do mapy); dotknięcie mapy tylko ją przesuwa – własną pozycję ręcznie ustawia przycisk „Wskaż moją pozycję na mapie”; AED zawsze ma ramkę „Gdzie jest” (gdy OSM nie ma opisu: jawny komunikat + adres, operator, piętro, szpital w pobliżu ≤ 250 m); szpital bez nazwy dostaje adres, duplikaty i budynki bez nazwy obok nazwanego szpitala są pomijane (`tidyHospitalRows`, działa na serwerze i w telefonie); układ mobilny bez vh/dvh (`body`/`.shell` `position:fixed; inset:0`) + reset po `pageshow` – dolny pasek nie wisi w połowie ekranu na iPhonie. `run.sh`: znacznik `medical.v27.checked` powoduje jednorazowe odświeżenie plików AED/szpitali w nowym formacie (AED mają dodatkowe pola: operator, piętro, szpital w pobliżu).
- **Dane AED i szpitali:** `server/medical-sync.mjs` (wywoływany z `run.sh` raz na dobę w tle, osobny od schronów; 16 zapytań po prostokątach z przerwami i ponownymi próbami, bo zapytanie „cała Polska” dawało HTTP 500/504; punkty za granicą odrzuca obrys Polski) pobiera z OpenStreetMap (Overpass) `emergency=defibrillator` i `amenity=hospital` w Polsce i zapisuje `aed.json` oraz `hospitals.json` (kompaktowe wiersze) na gałęzi `data`. Ochrona przed pustą odpowiedzią (min. 500 AED, 100 szpitali) – wtedy zostaje poprzedni plik. Wspólny kod: `js/medical.js`. Telefon pobiera pliki dopiero po wejściu w dany filtr; tryb offline zapisuje je w telefonie. Ostrzeżenia: dane społeczności, niezweryfikowane; przy zatrzymaniu krążenia najpierw 112; kolejki SOR na pacjent.gov.pl.
- Pulpit: kafelek „Schrony blisko” → „Pomoc w pobliżu” (ta sama pozycja i wygląd).

## Wersja 48: Alerty RCB o zagrożeniu z powietrza wprost ze strony RCB
- **Dlaczego:** RSO (komunikaty.tvp.pl) nie publikuje Alertów RCB o ataku z powietrza. 20.11.2026 o 6:30 RCB wysłało „Zagrożenie atakiem z powietrza” (Zamość, Hrubieszów, Tomaszów, Biłgoraj, potem większość Lubelskiego i Podkarpacia), a EGIDA tego nie pokazała.
- **Źródło:** RCB publikuje każdy taki alert na https://www.gov.pl/web/rcb/komunikaty i dopisuje kolejne wysyłki na górze tej samej strony („Aktualizacja - g. 07:30 …”) wraz z listą powiatów.
- **`server/rcb-watch.mjs`** (co minutę, uruchamiany z `run-neptun-watch.sh`; zapasowo co 5 min z `run.sh`): czyta listę i strony alertów „z powietrza” z ostatnich dni, zapisuje `/opt/egida/rcb-gov.json`, nowe wysyłki od razu wysyła na kanały Telegram województw (ZAGROŻENIE / OSTRZEŻENIE / ODWOŁANIE) i od razu uruchamia publikację komunikatów (`run.sh` w trybie „tylko alerty”). Log: `/opt/egida/rcb-log.txt`. Wyłączenie wysyłki: `RCB_TG=off` w `/opt/egida/env`.
- **Parser** `server/rcb-gov-lib.mjs`: różne zapisy godzin („Aktualizacja - g. 09:48”, „Aktualizacja! - 22:41”, „g. 2:30”, „10:20”, wpis bez godziny), województwa tylko z nazw województw (powiat opolski leży w lubelskim), przejście przez północ. Testy na prawdziwych stronach RCB: `server/test-fixtures/rcb/`, w tym odtworzenie piątku 20.11 minuta po minucie.
- **Ocena wagi** (`js/classify.js`): „Zagrożenie atakiem z powietrza. Znajdź bezpieczne miejsce” = czerwone; „Rosyjski atak powietrzny na Ukrainie. Sytuacja jest monitorowana” = żółte ostrzeżenie; odwołanie kończy oba, ale nie kasuje np. ostrzeżenia powodziowego 3. stopnia w tym samym województwie.
- **Strażnik** zgłasza, gdy strony RCB nie dało się odczytać przez 20 min.

## Powiadomienia na WhatsApp (Goniec)

- **`server/wa-mirror.mjs`:** każda wiadomość, która poszła na kanał Telegram województwa z `GONIEC_REGIONY` (domyślnie lubelskie), idzie też w tej samej treści do grupy WhatsApp przez Gońca (bot właściciela, repozytorium `lewym90/goniec`). Obejmuje wszystkich nadawców: `poll.mjs` (RSO), `rcb-watch.mjs` (Alerty RCB), `neptun-watch.mjs` (NEPTUN i wczesne ostrzeżenie), `tg-news.mjs` (wiadomości). Kopia tylko po udanej wysyłce na Telegram – tyle samo razy. HTML → formatowanie WhatsApp (`*`, `_`, link jako „tekst: adres”). Błąd Gońca nie psuje Telegrama.
- **Włączenie (root):** `bash /opt/egida/repo/server/install.sh --whatsapp` – sam zakłada kanał Gońca `egida-lubelskie` (grupa „EGIDA Lubelskie”), zapisuje klucz w `/opt/egida/env` (`GONIEC_KLUCZ`, `GONIEC_URL=http://127.0.0.1:<port Gońca>`, `GONIEC_REGIONY`) i wysyła próbę. Wyłączenie: `--whatsapp-off` / `--whatsapp-on` (plik `/opt/egida/whatsapp.off`). Próba ręczna: `node wa-mirror.mjs --test`.
- Testy: `server/test-wa-mirror.mjs` (6) i obserwator z atrapą Gońca w `server/test-early.mjs`.

## Wersja 50: wczesne ostrzeżenie (nieoficjalne)

- **Źródła (bez kluczy i rejestracji):** wiadomości 89 kanałów z NEPTUN (przekaźnik już je odbiera) oraz publiczny podgląd kanału Sił Powietrznych ZSU `t.me/s/kpszsu`, czytany przez przekaźnik raz na minutę. Kanał „Повітряна тривога” (`air_alert_ua`) od 7.09.2026 nie publikuje alarmów – nie używamy.
- **`server/early-lib.mjs`:** parser podglądu t.me, ocena wiadomości (obwody wołyński i lwowski lub wzmianka o Polsce = strefa „granica”; rówieński, tarnopolski, iwanofrankiwski, zakarpacki = „zachód”; wymagany obiekt: rakieta/dron/cel; wiadomości wielowierszowe wiersz po wierszu; „відбій” gasi wpisy obwodu; dłuższe niż 400 znaków pomijane). Ostrzeżenie trwa 30 min od ostatniej pasującej wiadomości. Sprawdzone na prawdziwych wpisach (m.in. 20.11.2026 rano i noc 9/10.09.2025).
- **Przekaźnik:** pole `early` w `/egida/neptun/snapshot` oraz `/egida/neptun/early` (działa też, gdy NEPTUN milczy). `EARLY_TG_CHANNELS` (domyślnie `kpszsu`), `EARLY_TG_MS` (min. 60 s).
- **Telegram** (`neptun-watch.mjs`): tylko strefa „granica” i tylko potwierdzone (Siły Powietrzne albo 2 różne kanały w 10 min); Wołyń → lubelskie, Lwów i wzmianka o Polsce → lubelskie + podkarpackie; najwyżej raz na 20 min na województwo (wyjątek: eskalacja do rakiet); bez zaległości starszych niż 10 min. Stan `/opt/egida/early-state.json`, wyłączenie `EARLY_TG=off`.
- **Aplikacja:** karta „Wczesne ostrzeżenie · nieoficjalne” na Pulpicie (co 30 s, przy zgodzie na warstwę NEPTUN) i nad mapą; gdy jest aktywna, zielony status mówi „Brak oficjalnych ostrzeżeń” zamiast „spokojnie”.
- **Strażnik:** kanał Sił Powietrznych nieodczytany > 60 min.

## Wersja 49: przekaźnik NEPTUN na serwerze EGIDA
- **Dlaczego:** każdy telefon łączył się z NEPTUN sam. Przy słabym zasięgu, aplikacji w tle albo przeciążeniu NEPTUN w czasie zmasowanego ataku widać było „Brak połączenia z NEPTUN”, a historii nocy nie było nigdzie.
- **`server/neptun-relay.mjs`** (proces stały; pilnujący `run-neptun-relay.sh` restartuje go po 2 s, a cron – `run-neptun-watch.sh` co minutę i `run.sh` co 5 min – sprawdza, czy pilnujący działa): jedno połączenie WebSocket z NEPTUN. REST `/threats` tylko gdy WebSocket milczy > 60 s (wtedy co 15 s) i resynchronizacja co 5 min; `/alerts` i `/messages` co 60 s tylko gdy WebSocket ich nie dostarcza. Wersja stanu rośnie tylko przy prawdziwej zmianie (telefony dostają wtedy 204). Port zajęty → kod 3, bez zapytań do NEPTUN. Nasłuchuje tylko na `127.0.0.1:18960` (`NEPTUN_RELAY_PORT`); na zewnątrz wystawia go Caddy pod `/egida/neptun/*`.
  - `GET /egida/neptun/snapshot` – obiekty (format NEPTUN /threats) + alarmy obwodów, gzip; `?since=<version>` → 204, gdy bez zmian.
  - `GET /egida/neptun/messages` – wiadomości z kanałów (aplikacja pobiera co 60 s).
  - `GET /egida/neptun/health` – stan przekaźnika.
  - Gdy NEPTUN milczy > 90 s: 503 – aplikacja przechodzi na NEPTUN bezpośrednio.
- **Historia:** `/opt/egida/neptun-history/RRRR-MM-DD.jsonl` (starsze dni `.jsonl.gz`, 60 dni): zmiany obiektów do 400 km od granicy Polski. Log: `/opt/egida/neptun-relay-log.txt`. Wyłączenie: `touch /opt/egida/relay.off`.
- **Aplikacja** (`js/neptun-feed.js`): gdy `CONFIG.neptun.relayUrl` jest ustawione – najpierw przekaźnik; po 2 błędach z rzędu NEPTUN bezpośrednio (jak dotąd), co 30 s próba powrotu na przekaźnik. Puste `relayUrl` = zachowanie sprzed v49.
- **Obserwator Telegram i dziennik** (`neptun-watch.mjs`, `neptun-log.mjs`) biorą dane najpierw z lokalnego przekaźnika (`server/neptun-source.mjs`), a gdy nie działa – z NEPTUN bezpośrednio. NEPTUN widzi więc jednego klienta.
- **Świeżość w aplikacji** liczona od `relay.lastOkAt` (i nagłówka `X-Relay-Age-Ms` przy 204), a nie od chwili odpowiedzi przekaźnika; alarmy obwodów starsze niż 10 min nie są podawane dalej.
- **Strażnik** zgłasza przekaźnik bez świeżych danych > 15 min (nie dubluje, gdy sam NEPTUN milczy; pomija, gdy istnieje `relay.off`).
- Wyłączenie/włączenie: `bash install.sh --relay-off` / `--relay-on`.
