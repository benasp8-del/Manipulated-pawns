# Manipulated Pawns 4.3

## Chess.com och Stockfish

I **Träningsanalys → Importera FEN eller PGN till analysfönstret** kan du klistra in notation eller välja en lokal fil. Granska positionen, välj halvdraget om det är ett PGN och bekräfta träningsanvändningen. **Analysera godkänd ställning** öppnar vald fönstertyp om ingen session redan är öppen. Samma öppna session tar emot följande manuellt godkända positioner. PGN läses som en huvudlinje. Grenvarianter och flera partier i samma fil ingår inte i importflödet.

Chess.com dokumenterar PGN-export från partigranskning. Kontrollerna i den generella analysvyn varierar med ställning och inloggning. PubAPI ger publicerade data och erbjuder ingen dokumenterad ström av lokala analysdrag. Chromes Capture Handle kräver att den delade sidan själv delar verifieringsinformation. Ett tillägg kan begränsas till en adress men behöver fortfarande en tillförlitlig signal för att skilja studier från pågående spel och en tillåten källa till positionsdata. Därför används manuellt godkänd överföring för externa källor. Det egna brädet uppdaterar Stockfish automatiskt. [Chess.com om PGN](https://support.chess.com/en/articles/8705305-how-do-i-get-a-pgn-of-my-game) · [PubAPI](https://support.chess.com/en/articles/9650547-what-is-the-pubapi-and-how-do-i-use-it) · [Capture Handle](https://developer.chrome.com/docs/web-platform/capture-handle) · [Tillägg och URL-matchning](https://developer.chrome.com/docs/extensions/develop/concepts/match-patterns)

OCR-statusen visar aktuell uppskattning, senaste tydliga observation med tid, manuell rapport, lagring och verifiering var för sig. En oklar avläsning får status okänd och lämnar den föregående observationen synlig. En manuell rapport kan återställas separat.

## Modelljämförelse

Sex frågor per modell kördes lokalt på Windows, AMD Ryzen 7 6800H med 16 GB RAM. llama.cpp b13269, fem CPU-trådar, GGUF Q4_K_M, 1 536 tokens kontext, högst 88 nya tokens och temperatur 0. Frågorna gällde öppning, rockad, taktik, slutspelsstrategi, ett Stockfish-förstaval och en följdfråga. Varje fråga fick samma korta faktaunderlag per modell. Minnet är högsta working set för testprocessen. Webbläsarens ONNX-filer, minne och svarstid skiljer sig från detta CPU-test.

| Modell | GGUF | Median per svar | Högsta working set | Observationer |
|---|---:|---:|---:|---|
| Qwen2.5 0.5B | 491 MB | 0,78 s | 0,52 GB | Svarade fel på rockadfrågan, upprepade fraser och gav ett oklart följdsvar. |
| Qwen3.5 0.8B | 580 MB | 1,55 s | 1,11 GB | Gav ett motsägelsefullt svar på rockad och fastnade i en upprepning vid motorfrågan. |
| Qwen2.5 1.5B | 1,12 GB | 1,79 s | 1,15 GB | Besvarade de sex frågorna sakligt. Följdsvaret hade språkliga fel. |
| SmolLM3 3B | 1,92 GB | 3,81 s | 2,21 GB | Klarade rockadfrågan. Motorförklaringen var längre och följdsvaret hade grammatikfel. |

Qwen2.5 1.5B svarade ”Nej, kungen får inte passera en angripen ruta vid rockad.” Qwen2.5 0.5B svarade ”Ja, kungen får passera en angripen ruta vid rockad.” Skillnaden visar varför regelunderlaget behöver vara synligt även när modellen får en korrekt regel i instruktionen.

Appen renderar nu modellens egen chat template uttryckligen, låter den styra specialsymboler, håller ihop efterföljande meddelanden med samma roll och använder det slutförda generatorsvaret. Modellens notation och värden i svar om bifogade ställningar jämförs med schackunderlaget före visning. Den kontrollen kan missa fel i löptext.

1.5B gav bäst svar i detta lokala CPU-test. ONNX-exporten på 1,79 GB gav initialiseringsfel i WebGPU och WASM efter nedladdning. Exporten på 1,22 GB gav `Aborted()` i WebGPU. Därför erbjuder appen Qwen2.5 0.5B och verifierat Stockfish-underlag. Ett WebGPU-test av 0.5B på frågan vad en gaffel är gav ett språkligt och sakligt oanvändbart svar. Fysisk Chromebook har inte verifierats för den här versionen. [Qwen2.5 0.5B](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF) · [Qwen3.5 0.8B](https://huggingface.co/bartowski/Qwen_Qwen3.5-0.8B-GGUF) · [Qwen2.5 1.5B](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF) · [SmolLM3 3B](https://huggingface.co/bartowski/HuggingFaceTB_SmolLM3-3B-GGUF)
