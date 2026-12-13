# Manipulated Pawns 4.0

## Resultat

V4B gav 544/544 korrekta pjäsförslag i webbläsaren på de 25 tidigare utvecklingsbilderna, med samma upptagenhetskontroll och noll upptagenhetsfel. V3B gav 531/544. Bilderna har analyserats tidigare. Vid övergång till V4B som standard behövs en ny, oberoende uppsättning från riktiga skärmdelningar. Experimentläget kräver fortfarande manuell granskning.

| Modell | Input | Validering | Valideringsförlust | Tidigare test 04/07 | Övriga utvecklingsbilder | Träning | CPU-batch 32, median | Vikter |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| V3B | 48 | 32/33 | 0,1411 | 37/37 | 318/324 | – | 4,73 ms | 79 752 byte |
| V4A | 48 | 33/33 | 0,1017 | 37/37 | 317/324 | 41,7 s | 4,89 ms | 79 752 byte |
| V4B | 64 | 33/33 | 0,0305 | 37/37 | 324/324 | 48,9 s | 8,33 ms | 142 608 byte |
| V4C | 48 | 33/33 | 0,0439 | 37/37 | 324/324 | 40,6 s | 5,50 ms | 135 680 byte |
| V4D | 64 + 48 | 33/33 | – | 37/37 | 324/324 | – | – | – |

V4A återanvänder V3:s arkitektur. V4B behåller rumslig information i ett 3 × 3 rutnät före klassificeringen. V4C delar upp färg- och typklassificering i två huvuden. V4D anropar V4C för nio lågt rankade fall på de 324 utvecklingsrutorna och gav samma antal rätt som V4B. V4B valdes enligt lägsta valideringsförlust. Bästa epok blev 14, 6 respektive 10 för A, B och C. Början på respektive inlärningstakt var 0,001, 0,0015 och 0,0012. Samtliga körde AdamW, label smoothing och early stopping med fyra epokers tålamod. V4B stannade efter epok 10.

V4B kördes också med 12 600 syntetiska exempel. Samma antal pjäser identifierades rätt som med 25 200, och valideringsförlusten var 0,0485 jämfört med 0,0305. Båda körningarna drog 3 600 syntetiska och 1 800 viktade verkliga exempel per epok. Skillnaden mellan körningarna är storleken på den syntetiska poolen, inte mängden data modellen ser per epok. Resultaten bygger på ett frö. Arkitektur, upplösning, augmentation och träningsparametrar skiljer sig från V3B, så deras bidrag har inte isolerats.

Rendering utgår från en verifierad BSD 3-Clause-uppsättning, Cburnett. Generatorn varierar proportioner inom rutan, förskjutning, utsnitt, upplösning (32–160 px), fyra brädteman, gul och röd markering, kontrast, JPEG-komprimering och oskärpa. Vid 25 200 bilder finns 2 250 per dam-, löpar-, torn- och kungsklass samt 1 800 per springar- och bondeklass. Kontaktkartan verifierade färg och form visuellt på alla 12 klasser. Kraftig beskärning tar ibland bort pixlar längst ut på basen eller kronan. Inga ytterligare licensierade pjässtilar ingick.

Verkliga källbilder delades innan augmentation. 01, 02, 03, 05, 06 och 10 gick till träning (150 pjäser), 08–09 till validering (33) och 04/07 till historiskt test (37). 11–25 används bara för utvecklingsutvärdering (324). Alla 25 ingår i diagnostiken. Ingen ny oberoende uppsättning fanns.

## Förväxlingar och poäng

V3B:s 13 fel gick samtliga till rätt färgs torn. De drabbade 1 svart löpare, 9 vita löpare och 3 vita damer. Inga färgbyten observerades på originalutsnitten. Särskilt bild 24 g3 fick torn med cirka 0,91 trots att pjäsen var en vit dam. På bild 11 växlade den svarta löparen f8 mellan löpare och torn beroende på utsnittets indrag. Det är därför viktigt att skilja mellan rå klassificering, poäng och regelkontroll.

| Klass | V3B rätt | V4B rätt |
|---|---:|---:|
| Svart löpare | 22/23 | 23/23 |
| Svart kung | 25/25 | 25/25 |
| Svart springare | 28/28 | 28/28 |
| Svart bonde | 143/143 | 143/143 |
| Svart dam | 13/13 | 13/13 |
| Svart torn | 32/32 | 32/32 |
| Vit löpare | 19/28 | 28/28 |
| Vit kung | 25/25 | 25/25 |
| Vit springare | 30/30 | 30/30 |
| Vit bonde | 148/148 | 148/148 |
| Vit dam | 13/16 | 16/16 |
| Vitt torn | 33/33 | 33/33 |

Den fullständiga 12 × 12-förväxlingsmatrisen för vardera modellen sparades som CSV i den lokala körmappen. Tabellen ovan och de tre felvägarna bestämmer alla matrisvärden. Vid poänggräns 0,90 hade V3B 435 rätt, 1 fel och 108 undanhållna. V4B hade 510 rätt, 0 fel och 34 undanhållna. Poängen är okalibrerade och gränsen godkänner inga pjäser automatiskt i appen.

## Bildkedjan

| Prov, samma 544 utsnitt | V3B | V4B |
|---|---:|---:|
| Korrigerad automatisk geometri | 531 | 544 |
| Omcentrerad pjäs | 533 | 544 |
| Grå bakgrund | 499 | 515 |
| Blå bakgrund | 493 | 515 |
| Simulerad gul markering | 500 | 537 |
| Nedskalning till 32 px och oskärpa | 351 | 523 |
| Enbart bakgrund, som negativ kontroll | 144 | 148 |

Bakgrund och komprimering kan fortfarande flytta klassgränser. Den negativa kontrollen visar varför upptagenhetskontrollen måste finnas före CNN. Andelen dominerande bakgrund hade median 57,0 % i verkliga utsnitt och 52,8 % i ett märkt syntetiskt jämförelseurval. Syntetisk grafik kan fånga storleks- och bakgrundsvariation, och lämnar fortfarande ett glapp mot Chess.coms faktiska grafik och markeringar. En falsk slutledning vore att jämställa simulerade gula och röda rutor med en riktig skärmdelning.

Produktionskedjan hittar brädet, preciserar rutkanterna, använder orienteringen för att namnge rutan och beskär upptagna rutor med 12 % indrag. Python och webbläsaren använder RGB/NCHW och samma skala. V3B har en ytterligare bilinjär skalning 64→48. V4B behåller de 64 pixlarna. Den befintliga orienteringsregressionen verifierade rätt riktning där den kunde bekräftas. Vid osäker orientering ber appen om ett manuellt val. V4B-provet på 25 bilder använde känd orientering för att isolera klassificeringen. Historiska geometritester i `geometry-final/summary.md` innehåller orienterings-, skalfaktor- och markeringsprov.

ONNX väger 154 315 byte. Python/ONNX skilde högst 0,00000334 i logits på 33 valideringsutsnitt. ONNX Runtime Web skilde högst 0,00000227 från PyTorch och tog i median 31,9 ms för modellkörningen per bräde (utan detektion eller beskärning). Windows-maskinen har ett RTX 3060-kort. Den befintliga PyTorch-miljön är en CPU-version, så träningen kördes med sex CPU-trådar.

## Lokal reproduktion och artefakter

Kör från projektroten i PowerShell med ett nytt katalognamn för varje träning:

```powershell
& ml-prototype/.venv/Scripts/python.exe ml-prototype/train_v4.py --output ml-prototype/cnn-v4-24000 --per-class 1800 --epochs 14 --draws 3600
& ml-prototype/.venv/Scripts/python.exe ml-prototype/train_v4.py --output ml-prototype/cnn-v4-12000 --per-class 900 --variants V4B --draws 3600
& ml-prototype/.venv/Scripts/python.exe ml-prototype/diagnose_v4.py ml-prototype/cnn-v4-24000
```

Körmapparna innehåller sparade vikter, separata epokrapporter, fullständiga matriser, fel per ruta, ONNX, diagnostik och en kontaktkarta. Generatorn skapar varianterna reproducerbart i minnet. Det äldre datasetet och alla tidigare vikter finns kvar. `export_v4.py` kan verifiera en redan tränad kontrollpunkt igen.

I webbappen uppdaterar bekräftade korrigeringar ett lokalt referensminne. Det kan ge ett extra förslag i rutdetaljerna. Regelkontrollen och användarens granskning avgör vilken ställning tränaren får. Språkmodellen får endast text med de schackfakta som Stockfish och chess.js har tagit fram. I webbläsaren som användes för test saknades den färdiginstallerade språkmodellen, så tränaren och dess reservläge verifierades utan generativ inferens.
