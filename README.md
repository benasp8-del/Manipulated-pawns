# Manipulated Pawns

Kostnadsfri webbapp. Skärmläsningen använder webbläsarens inbyggda skärmdelning och lokal bildanalys. Skärmbilder skickas inte till någon tjänst och inga API-nycklar används.

## Starta på Windows

Skärmdelning kräver en modern webbläsare med tillstånd för Screen Capture API. Vi rekommenderar Chrome eller Edge via localhost:

1. Öppna PowerShell i projektmappen.
2. Starta en lokal server med py -m http.server 8000 (eller python -m http.server 8000).
   Alternativt: `node serve-local.js` (serverar WebAssembly med rätt MIME-typ).
3. Öppna http://localhost:8000.
4. Öppna Skärmläsning, välj Vit eller Svart och bekräfta Fair Play-texten.
5. Klicka Välj fönster eller flik och välj Chess.com i webbläsarens delningsdialog.
6. För pjäsigenkänning: öppna en avslutad match i analysläget vid startpositionen och klicka Kalibrera från startställning. Kalibreringen sparar separata referenser för alla 32 startpjäser, inklusive båda färgerna. Gå sedan igenom dragen; osäkra rutor markeras och kan korrigeras manuellt.
7. För motortest: öppna Träningsanalys, klistra in en FEN (eller behåll startställningen) och välj Analysera med Stockfish. Resultaten visas när den lokala motorn har sökt till djup 14.

Stoppa delningen med knappen eller webbläsarens delningsindikator. Stoppa den lokala servern med Ctrl+C. Om Python saknas måste Python 3 eller en annan kostnadsfri lokal webbserver användas. Localhost är den rekommenderade startvägen; vissa webbläsare behandlar även lokala file://-sidor som säkra.

## Chromebook

När GitHub Pages har aktiverats kan du öppna [Manipulated Pawns](https://benasp8-del.github.io/Manipulated-pawns/) i Chrome.
Kopiera projektmappen till Chromebook, starta en lokal server i Linux-miljön med python3 -m http.server 8000 och öppna http://localhost:8000 i Chrome.

## GitHub Pages

1. Kör `node build-pages.mjs` från projektroten. Scriptet uppdaterar `docs/` från en uttrycklig lista och vägrar fortsätta om den innehåller okända filer eller länkar.
2. Kör `node serve-local.js --pages` och öppna [förhandsvisningen](http://127.0.0.1:8000/Manipulated-pawns/). Använd miljövariabeln `MP_PORT` om porten är upptagen.
3. Granska alla filer som kan bli offentliga med `git -c core.quotepath=false status --short --untracked-files=all` och kontrollera redan spårade filer med `git ls-files`. `docs/` är webbplatsen. Övriga versionerade filer blir också synliga i det offentliga repositoryt. Publiceringsmappen innehåller körkod, logga, mallarnas numeriska bilddeskriptorer, V3B:s ONNX-vikter, Stockfish med källkod, ONNX Runtime Web, lokala typsnitt och licenser.
4. Efter godkännande, logga in med Git Credential Manager (`git credential-manager github login`). Ställ in Git-namn och e-post för denna mapp. GitHubs noreply-adress kan användas om e-postadressen ska förbli privat.
5. Vid första publiceringen på den tomma grenen, kör `git branch -m main` (om grenen har annat namn). Kör därefter `git add -A`, granska `git diff --cached --name-status` och skapa första committen med `git commit -m "Prepare Manipulated Pawns for GitHub Pages"`. Kör `git push -u origin main`.
6. Gå till repositoryts **Settings → Pages**, välj **Deploy from a branch**, välj **main** och **/docs** och spara. Kontrollera GitHubs byggstatus, välj **Enforce HTTPS** om alternativet visas och öppna [webbplatsen](https://benasp8-del.github.io/Manipulated-pawns/).

Vid framtida ändringar, uppdatera källfilerna, kör `node build-pages.mjs`, testa förhandsvisningen och granska Git-diffen. Lägg till, committa och pusha ändringarna till samma gren. GitHub Pages uppdaterar då webbplatsen från `docs/`. Träningsmaterial, rapporter och skärmbilder ligger kvar i den lokala utvecklingsmappen.

Stockfish och ONNX Runtime Web körs med en tråd, så publiceringen behöver inga COOP- eller COEP-headers. Skärmdelning kräver en säker webbläsarkontext, användarens tillstånd och webbläsarens stöd för vald delningskälla. Skärmbilder och träningsbilder som öppnas i appen bearbetas i webbläsaren.

## Fair Play och begränsningar

Använd analys endast på avslutade partier mot människor eller mot dator. Chess.com tillåter inte extern hjälp eller motoranalys i partier som pågår mot andra personer.

Brädletaren söker ett 8×8-rutmönster, uppskattar orientering och jämför lokal silhuett, formproportioner och färg mot kalibreringsexemplar. Matchsäkerheten väger likheten mot bästa referens mot avståndet till nästa färg-/pjäsgrupp. Poängen är okalibrerad. Låg matchsäkerhet behåller den gula markeringen även när en automatisk kandidat visas. Manuella korrigeringar markeras blått och finns kvar så länge samma ruta fortfarande matchar bilden som korrigerades. chess.js 1.4.0 (BSD-2-Clause) kontrollerar kungar och lagliga drag från senast godkända position.

Träningsanalysen använder den lokalt paketerade Stockfish.js 19.0.2 lite single-threaded WebAssembly-motorn. `serve-local.js` är en inbyggd, beroendefri Node.js-server med korrekt `application/wasm`-typ. Se `STOCKFISH_NOTICES.md` och `vendor/stockfish/COPYING.txt` för licens och källor.

Automatisk orientering och klassificering kan missa pjäser vid exempelvis animationer, markeringar eller skymda rutor. Granska och bekräfta brädet, välj vem som är vid draget och ange kända FEN-uppgifter. **Analysera granskad ställning** skickar en fryst kopia till analyssessionen och lämnar skärmdelningen aktiv. FEN kan också redigeras direkt på träningssidan. Standardvärdena vid överföring ger en ny träningsställning utan rockadrätt eller en passant och med halvdrags- och hel­dragsräknarna 0 och 1.

### Följ Chess.coms analysbräde

1. Dela fliken med Chess.coms analysbräde. Godkänn en startpunkt med alla sex FEN-fält. Du kan också importera en FEN eller PGN under **Träningsanalys**. En godkänd import används som startpunkt när pjäsplaceringen matchar det delade brädet.
2. Spela ett drag i taget på analysbrädet. Manipulated Pawns jämför hela den nya pjäsplaceringen med de lagliga dragen från startpunkten. Vid en entydig matchning förbereder appen sida vid draget, rockadrättigheter, en passant och dragräknare.
3. Granska brädet och klicka på **Godkänn och analysera**. Samma analyssession används. Skärmdelningen fortsätter och tidigare resultat rensas när brädet ändras.

Om flera drag har hoppats över, eller om pjäserna inte kan läsas pålitligt, kan du korrigera rutorna eller godkänna en ny fullständig FEN. Varje extern ställning kräver godkännande. Chess.coms dokumenterade [PubAPI](https://support.chess.com/en/articles/9650547-what-is-the-pubapi-and-how-do-i-use-it) ger ingen verifierad åtkomst till det aktuella analysbrädet. [Analysbrädets FEN- och PGN-funktioner](https://support.chess.com/en/articles/8583825-how-do-i-use-the-analysis-board) kan användas för manuell import och för att ange känd historik.

## Regressionstest

Kör `node tests/vision-regression.mjs`. Testet genererar lokala syntetiska bräden och rapporterar rätt, fel, missade och osäkra pjäser i startställning, mittspel, en ställning med många slagna pjäser och en kung i schack. Det verifierar också regelmotorn för lagliga/omöjliga drag samt slag, rockad, promotion och en passant. Syntetiska resultat bekräftar algoritmens grundflöde men ersätter inte validering mot skärmbilder från faktiska Chess.com-teman.

## CNN V4 och Manipulated GPT

V4B är standard. Välj **V3B (reserv)** under Skärmläsning → Avancerade inställningar för att byta modell. Samma regelkontroll och manuella godkännande gäller för båda modellerna.

Spellägesigenkänningen använder lokal OCR i en worker. Den läser text utanför brädet högst var 30:e sekund under avläsningen. **Fel spelläge?** rättar uppgiften för den aktuella källan. Om du väljer att spara rapporten behålls bara den uppskattade och rapporterade kategorin lokalt. En uppskattning ger ingen verifiering av den externa källan. Stockfish uppdateras automatiskt för appens eget träningsbräde. För skärmläsning behöver varje ställning granskas och överföras. När en ändring på det delade brädet upptäcks pausas den gamla importen tills en ny är godkänd. Kör `node tests/game-mode.mjs` för de regelbaserade spellägestesterna.

**Spara bekräftade korrigeringar** är frivilligt. När en regelkontrollerad position överförs sparar webbläsaren silhuett, ljushet, etikett och pjäsplacering för de korrigerade rutorna med upptagenhetsdata. Nära referenser från tre olika granskade ställningar måste stödja samma etikett för att den ska föreslås i rutdetaljerna. Referenserna uppdaterar lokala förslag och skrivs aldrig in i CNN-vikterna. Knappen **Rensa träningsreferenser** tar bort dem. Testa minnet med `node tests/correction-learning.mjs`.

**Manipulated GPT** erbjuder lokal chatt, dragövningar och ett redigerbart lokalt minne. I **Modellinställningar** körs Qwen2.5 0.5B (786 MB) med WASM eller WebGPU. Hugging Face levererar vikterna först efter klick på **Ladda vald modell**. Prompt API kan väljas när webbläsaren har en färdiginstallerad modell med svenskt stöd. **Visa Stockfish-underlag** kontrollerar en ställning även utan språkmodell. Konkreta drag och motorvärden i genererade positionssvar jämförs med underlaget före visning. Den kontrollen täcker notation och vissa tal. Den kan missa fel i löptext och påståenden om orsak och verkan.

**Learning Center** visar lokal träningsdata, kända utvecklingsresultat och spellägesrapporter. Referensfiler innehåller etiketter, silhuettmasker och godkända pjäsplaceringar. Import lägger till validerade referenser lokalt. Chatthistorik och träningspreferenser redigeras och raderas i GPT-fliken **AI-minne**.

### Modellval i 4.2

| Alternativ | Nedladdning och körning | Språk och verifiering |
|---|---|---|
| [Qwen2.5 0.5B Instruct i ONNX](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct) | 786 MB vikter (q4). Transformers.js kör med WASM eller WebGPU. Räkna med flera GB tillgängligt minne. | Flerspråkig, Apache-2.0. Generering verifierades i båda lägena på Windows. Litet språktest visade svenska men otillförlitliga schackförklaringar. |
| [SmolLM2 360M Instruct](https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct/tree/main/onnx) | 388 MB vikter (q4). ONNX-export finns för Transformers.js. | Engelska är huvudspråket. Apache-2.0. Jämförd via modellkort, utan egen inferensmätning. |
| [WebLLM med Qwen2.5 0.5B](https://webllm.mlc.ai/models/) | Alternativ körmiljö med WebGPU. WebLLM anger cirka 945 MB grafikminne för q4f16-varianten. | Samma flerspråkiga basmodell. Ingen WASM-reserv i WebLLM. Jämförd via dokumentationen. |

WASM körs i en tråd. WebGPU kräver stöd och en tillgänglig adapter. Minne och kvalificerad svensk svarskvalitet på fysisk Chromebook har inte verifierats.

Se [4.3-testprotokollet](RELEASE-4.3.md) för analysimport och den svenska modelljämförelsen. Se [V4-rapporten](ml-prototype/V4-REPORT.md) för CNN-tester och deras begränsningar.
