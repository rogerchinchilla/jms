# JMS Export Calculator: testing package

## What's inside

| Path | What it is |
|---|---|
| `filemaker/JMS Calculator.fmp12` | The FileMaker version of the calculator. Open it in FileMaker Pro. |
| `index.html` + `jms-data.js` | The web version. Open `index.html` in a browser; it needs internet for the VIN lookup (NHTSA). |
| `docs/guide.html` | The full guide (English and Spanish): how the calculator works, the categories, the price formulas and the known gaps. |
| `jms-rates.xlsx` | The source rate sheet. |
| `filemaker/import/` | The data tables loaded into FileMaker (CSV and JSONL). |
| `filemaker/build/` | The scripts that generate the FileMaker fields, scripts and layout. Only needed to change the FileMaker file. |

## What to test

The FileMaker file and the web page should give the same result for the same quote.

1. Pick a category, origin port, destination country and port, and enter the vehicle value.
2. Enter a 17-character VIN. The VIN decides the category:
   - Pickups, SUVs and minivans are **Passenger Car**: flat rate, no dimensions.
   - Cargo vans, Sprinters, buses and trucks are **Truck / Van / Bus / Coach**: length, width and height are required and the price is per cubic meter.
   - Motorcycles are **Motorcycle**: flat $850 freight.
   - If the wrong category was picked, it switches and shows "Category changed to … to match the VIN."
3. Vehicles older than the destination country's limit are blocked.
4. **High and Heavy** has no VIN and is always priced by dimensions and weight.

Sample VINs that were used in testing:

| VIN | Vehicle | Category |
|---|---|---|
| 1FTFW1ET5DFC10312 | Ford F-150 | Passenger Car |
| 1GNSKBKC7FR123456 | Chevrolet Tahoe | Passenger Car |
| 5FNRL6H78KB012345 | Honda Odyssey | Passenger Car |
| 1FTYR2CM5KKA12345 | Ford Transit van | Truck / Van / Bus / Coach |
| 1BAKGCPA1CF283215 | Blue Bird bus | Truck / Van / Bus / Coach |
| JH2RC5007LK200191 | Honda motorcycle | Motorcycle |

Note: the FileMaker file still holds some test quotes and a "ZZ Test · Run All" script from development. They can be ignored or deleted.
