// Builds the FileMaker import files and table definitions for "JMS Calculator.fmp12".
// Usage: node filemaker/build/generate.js
// Reads ../../jms-data.js; writes filemaker/import/*.csv and filemaker/build/out/*.xml

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "..");
const OUT_CSV = path.join(ROOT, "filemaker", "import");
const OUT_XML = path.join(__dirname, "out");
fs.mkdirSync(OUT_CSV, { recursive: true });
fs.mkdirSync(OUT_XML, { recursive: true });

global.window = {};
// eslint-disable-next-line no-eval
eval(fs.readFileSync(path.join(ROOT, "jms-data.js"), "utf8") + ";global.JMS = JMS_DATA;");
const D = global.JMS;

// ---------- constants ----------
const CONTRACT_ID = "JMS-RATECARD-2026";
const CARRIER_ID = "JMS";
const START = "01/01/2026";
const END = "12/31/2027";
const OPEN_END = "12/31/2099";
const ISO_COUNTRY = { DR: "DO", CR: "CR", HN: "HN", SV: "SV", GT: "GT", PA: "PA" };

// ---------- CSV helpers ----------
const q = (v) => {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const writeCsv = (name, header, rows) => {
  const body = [header, ...rows.map((r) => header.map((h) => r[h]))]
    .map((r) => r.map(q).join(","))
    .join("\r\n");
  fs.writeFileSync(path.join(OUT_CSV, name), body + "\r\n", "utf8");
  return rows.length;
};

// ---------- data ----------
const carriers = [{ CarrierID: CARRIER_ID, CarrierName: "JMS Express rate card", SCAC: "", ContactEmail: "", IsActive: 1 }];

// The Service Contract is the source of every rule a quote checks: dates, status, insurance,
// validity, which lanes/categories it covers (RATES), age limits and manual-quote cargo (CONTRACT_RULES).
const contracts = [{
  ContractID: CONTRACT_ID, CarrierID: CARRIER_ID, ContractNumber: "JMS-RC-2026", ContractName: "JMS Express Rate Card 2026",
  AmendmentNumber: 0, ParentContractID: "", AgreementType: "Published Tariff", StartDate: START, EndDate: END,
  DateBasis: "Sailing Date", Status: "Active", Currency: "USD", InsuranceRatePct: 2, QuoteValidityDays: 15,
  AllowsNonRunning: 1, BrokerMargin: 300, DocFee: 250, ApprovedBy: "", ApprovedOn: "",
  Notes: "Loaded from jms-data.js (rates include the per-port adjustment the web calculator applies). Placeholder dates: replace with the carrier's real contract dates and attach the signed PDF. BrokerMargin and DocFee are stored but not added to quotes, same as the web calculator.",
}];

const countries = Object.entries(D.countries).map(([k, name]) => ({ CountryCode: ISO_COUNTRY[k] || k, CountryName: name }));

const ports = [
  ...D.originPorts.map((p) => ({
    PortID: p.id, PortName: p.label, CountryCode: "US", CountryName: "United States", PortRole: "US Origin",
    CBPPortCode: p.cbpPortCode, ScheduleKCode: "", UNLOCODE: "", CoastSide: "", Notes: p.notes || "", IsActive: 1,
  })),
  ...D.destinationPorts.map((p) => ({
    PortID: p.id, PortName: p.label, CountryCode: ISO_COUNTRY[p.countryKey], CountryName: D.countries[p.countryKey],
    PortRole: "Foreign Destination", CBPPortCode: "", ScheduleKCode: p.scheduleKCode, UNLOCODE: p.unLocode,
    CoastSide: p.side || "", Notes: "", IsActive: 1,
  })),
];

// Same columns as the web getComplianceCategoryKey(). "bus_coach" is the age category of a bus entered under Truck / Van / Bus / Coach.
const ruleCols = { passenger_car: "passenger", motorcycle: "passenger", truck_bus: "passenger", bus_coach: "bus", high_heavy: "truckHeavy" };
const countryRules = [];
const ruleBase = { ContractID: CONTRACT_ID, StartDate: START, EndDate: END, LastVerifiedOn: "", VerifiedBy: "" };
Object.entries(D.complianceTable).forEach(([k, limits]) => {
  Object.entries(ruleCols).forEach(([cat, col]) => {
    countryRules.push({
      RuleID: `AGE-${ISO_COUNTRY[k]}-${cat}`, ...ruleBase, RuleType: "Vehicle Age", CountryCode: ISO_COUNTRY[k], Category: cat,
      CargoType: "", MaxAgeYears: limits[col] === null || limits[col] === undefined ? "" : limits[col],
      AgeBasis: "Model Year", Requirements: "",
      LegalSource: "Not verified. Copied from the web calculator's complianceTable; confirm with a customs broker.",
    });
  });
});
SPECIAL_CARGO().forEach((c, i) => countryRules.push({
  RuleID: `MANUAL-${i + 1}`, ...ruleBase, RuleType: "Manual Quote Cargo", CountryCode: "", Category: "high_heavy", CargoType: c,
  MaxAgeYears: "", AgeBasis: "", Requirements: "Needs flat rack or breakbulk handling. Quote manually.", LegalSource: "Web calculator rule",
}));
function SPECIAL_CARGO() { return ["Crane (Mobile/All-Terrain)", "Drilling Rig", "Concrete Pump Truck", "Agriculture Tractor (With Attachments)"]; }

const rates = [];
const surcharges = [];
let rateCount = 0;
const addRate = (o, p, cat, tier, basis, base) => {
  const id = `${o}-${p}-${cat}-${tier}`.toUpperCase();
  rates.push({
    RateID: id, ContractID: CONTRACT_ID, OriginPortID: o, DestinationPortID: p, Category: cat, VehicleTier: tier,
    Condition: "Either", RateBasis: basis, BaseRate: base, MinimumCharge: 0, MaxLengthM: "", MaxWidthM: "",
    MaxHeightM: "", MaxWeightKg: "", StartDate: START, EndDate: END, TransitDays: "", SailingFrequency: "", IsActive: 1,
  });
  rateCount += 1;
  return id;
};
const addSur = (rateId, code, desc, basis, amount, order) => {
  surcharges.push({
    SurchargeID: `${rateId}-${code}`, ContractID: CONTRACT_ID, RateID: rateId, SurchargeCode: code, Description: desc,
    Basis: basis, Amount: amount, StartDate: START, EndDate: END, IncludedInFreight: 0, SortOrder: order,
  });
};

const lanes = [];
D.originPorts.forEach((o) => {
  const lookup = D.routeLookupByOriginPort[o.id] || {};
  D.destinationPorts.forEach((p) => {
    const key = lookup[p.id];
    const base = key && D.shippingRates[key];
    if (!base) return;
    const r = D.portRateAdjustments.getAdjustedRateConfig(base, o.id, p.id);
    lanes.push({ o: o.id, p: p.id, r });

    addRate(o.id, p.id, "passenger_car", "ANY", "Flat per Unit", r.passenger_car_flat);
    // Motorcycles: one fixed all-in amount on every route (web motorcycleFlatRate).
    addRate(o.id, p.id, "motorcycle", "ANY", "Flat per Unit", D.motorcycleFlatRate);
    // Pickups under Truck / Van / Bus / Coach use the SUV rate: base + BAF + LSF.
    const suv = addRate(o.id, p.id, "truck_bus", "SUV", "Flat per Unit", r.suv.base);
    addSur(suv, "BAF", "Bunker Adjustment Factor", "Flat per Unit", r.suv.baf, 10);
    addSur(suv, "LSF", "Low Sulphur Fuel", "Flat per Unit", r.suv.lsf, 20);
    [["truck_bus", "Per CBM"], ["high_heavy", "Per CBM"]].forEach(([cat, basis]) => {
      const id = addRate(o.id, p.id, cat, "ANY", basis, r.dimensions_base_cubic_meter_rate);
      addSur(id, "BAF", "Bunker Adjustment Factor", "Per CBM", r.dimensions_baf_cubic_meter_rate, 10);
      addSur(id, "SRC", "Security Related Charges", "Per CBM", r.dimensions_src_cubic_meter_rate, 30);
      addSur(id, "THC-ORIGIN", "Terminal Handling, wheeled units", "Flat per Unit", r.dimensions_thc_fee, 40);
      addSur(id, "COURIER", "Document courier (FedEx)", "Flat per Unit", r.dimensions_fedex_fee, 50);
    });
  });
});
// Tier "ANY" is stored as "Any"
rates.forEach((r) => { if (r.VehicleTier === "ANY") r.VehicleTier = "Any"; });
rates.forEach((r) => { r.RateID = r.RateID.replace(/-ANY$/, "-ANY"); });


const counts = {
  carriers: writeCsv("CARRIERS.csv", Object.keys(carriers[0]), carriers),
  contracts: writeCsv("SERVICE_CONTRACTS.csv", Object.keys(contracts[0]), contracts),
  countries: writeCsv("COUNTRIES.csv", Object.keys(countries[0]), countries),
  ports: writeCsv("PORTS.csv", Object.keys(ports[0]), ports),
  contract_rules: writeCsv("CONTRACT_RULES.csv", Object.keys(countryRules[0]), countryRules),
  rates: writeCsv("RATES.csv", Object.keys(rates[0]), rates),
  surcharges: writeCsv("SURCHARGES.csv", Object.keys(surcharges[0]), surcharges),
};
console.log("lanes", lanes.length, counts);

// ---------- FileMaker table definitions (fmxmlsnippet, clipboard class XMTB) ----------
const T = (name, fields) => ({ name, fields });
const f = (name, type, extra = {}) => ({ name, type, ...extra });
const calc = (name, type, formula, extra = {}) => ({ name, type, formula, calc: true, stored: false, ...extra });
const scalc = (name, type, formula, extra = {}) => ({ name, type, formula, calc: true, stored: true, ...extra });

const auditFields = (tbl) => [
  f("CreatedBy", "Text", { autoCalc: "Get ( AccountName )" }),
  f("CreatedOn", "TimeStamp", { creationValue: "CreationTimeStamp" }),
];

const template = fs.readFileSync(path.join(__dirname, "summary-template.html"), "utf8").replace(/\r?\n/g, "\n");
const fmString = (s) => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/¶/g, "\\¶") + '"';

const SPECIAL_UNUSED = ["Crane (Mobile/All-Terrain)", "Drilling Rig", "Concrete Pump Truck", "Agriculture Tractor (With Attachments)"];
const iso = (x) => `Date ( Middle ( ${x} ; 6 ; 2 ) ; Middle ( ${x} ; 9 ; 2 ) ; Left ( ${x} ; 4 ) )`;
const sql = (s) => fmString(s);

const quotes = T("QUOTES", [
  // ---- identity ----
  f("QuoteID", "Text", { autoCalc: "Get ( UUID )", noEdit: true, comment: "Primary key." }),
  f("QuoteNumber", "Number", { serial: 1001, comment: "Quote number shown to the customer." }),
  f("QuoteDate", "Date", { autoCalc: "Get ( CurrentDate )", comment: "Date the quote was created." }),
  f("CustomerName", "Text"),
  // ---- Step 1 ----
  f("Category", "Text", { comment: "Passenger Car / Motorcycle / Truck / Van / Bus / Coach / High and Heavy (same labels as the web calculator)." }),
  f("OriginPort", "Text", { autoCalc: 'If ( Self = "Select origin" ; "" ; Self )', overwrite: true, comment: "Origin port as picked on the layout (web order: the custom Origin Ports list). Picking \"Select origin\" empties it, as on the web. OriginPortID follows it." }),
  f("OriginPortID", "Text", { autoCalc: `If ( IsEmpty ( OriginPort ) ; "" ; Let ( r = ExecuteSQL ( ${sql("SELECT PortID FROM PORTS WHERE PortName = ? AND PortRole = 'US Origin'")} ; "" ; "" ; OriginPort ) ; If ( r = "?" ; "" ; r ) ) )`, overwrite: true, comment: "Filled in from OriginPort." }),
  f("DestinationCountry", "Text", { autoCalc: 'If ( Self = "Select country" ; "" ; Self )', overwrite: true, comment: "Destination country name as picked on the layout. Picking \"Select country\" empties it." }),
  f("DestinationCountryCode", "Text", { autoCalc: `If ( IsEmpty ( DestinationCountry ) ; "" ; Let ( r = ExecuteSQL ( ${sql("SELECT CountryCode FROM COUNTRIES WHERE CountryName = ?")} ; "" ; "" ; DestinationCountry ) ; If ( r = "?" ; "" ; GetValue ( r ; 1 ) ) ) )`, overwrite: true, comment: "Filled in from DestinationCountry; it filters the destination ports." }),
  f("DestinationPort", "Text", { autoCalc: 'If ( Self = "Select port" ; "" ; Self )', overwrite: true, comment: "Destination port as picked on the layout (web order, Pacific ports first). Picking \"Select port\" empties it. DestinationPortID follows it." }),
  f("DestinationPortID", "Text", { autoCalc: `If ( IsEmpty ( DestinationPort ) ; "" ; Let ( r = ExecuteSQL ( ${sql("SELECT PortID FROM PORTS WHERE PortName = ? AND CountryCode = ? AND PortRole = 'Foreign Destination'")} ; "" ; "" ; DestinationPort ; DestinationCountryCode ) ; If ( r = "?" ; "" ; GetValue ( r ; 1 ) ) ) )`, overwrite: true, comment: "Filled in from DestinationPort." }),
  f("ServiceContractID", "Text", { comment: "Optional. Leave empty to use the Active service contract in force on the sailing date." }),
  f("SailingDate", "Date", { comment: "Estimated sailing. Rates are chosen for this date; if empty, the quote date is used." }),
  // ---- Step 2 ----
  f("VIN", "Text"),
  f("DimensionsUnit", "Text", { constant: "Inches" }),
  f("DimLength", "Number"), f("DimWidth", "Number"), f("DimHeight", "Number"),
  f("WeightLbs", "Number"),
  f("CargoType", "Text", { autoCalc: `If ( Self = "Select cargo type" or Exact ( Self ; Upper ( Self ) ) ; "" ; Self )`, overwrite: true, comment: "Picking \"Select cargo type\" or a group header (the all-capital lines) empties it, as on the web." }),
  f("CargoDescription", "Text"),
  f("MachYear", "Text", { autoCalc: 'If ( Self = "Select year" ; "" ; Self )', overwrite: true, comment: "High and Heavy model year (optional)." }),
  f("MachMake", "Text", { comment: "High and Heavy make, typed in (optional)." }),
  f("MachModel", "Text", { comment: "High and Heavy model, typed in (optional)." }),
  f("MachSerial", "Text", { comment: "High and Heavy serial number, typed in (optional)." }),
  // ---- Step 3 ----
  f("IsRunning", "Text", { comment: "Empty until Yes or No is chosen, as on the web." }),
  f("DeclaredValue", "Number"),
  f("Notes", "Text"),
  // ---- NHTSA (set by the Decode VIN script) ----
  f("NHTSAResponse", "Text", { comment: "Full JSON returned by NHTSA vPIC DecodeVinValues." }),
  f("VINDecodedFor", "Text", { comment: "The VIN the stored NHTSA response belongs to." }),
  f("VINDecodedOn", "TimeStamp"),
  f("VINLookupError", "Text"),
  f("VINCategoryNote", "Text", { comment: "Set when the decoded VIN moved the quote to another vehicle category (VIN · Match Category)." }),
  ...auditFields("QUOTES"),
  // ---- relationship keys ----
  scalc("kOriginRole", "Text", '"US Origin"', { comment: "Key for the origin-port value list." }),
  // ---- NHTSA fields ----
  ...[["v_ErrorCode", "ErrorCode", "Text"], ["v_ErrorText", "ErrorText", "Text"], ["v_SuggestedVIN", "SuggestedVIN", "Text"],
    ["v_ModelYear", "ModelYear", "Number"], ["v_Make", "Make", "Text"], ["v_Model", "Model", "Text"],
    ["v_BodyClass", "BodyClass", "Text"], ["v_VehicleType", "VehicleType", "Text"], ["v_FuelType", "FuelTypePrimary", "Text"],
    ["v_DisplacementCC", "DisplacementCC", "Number"], ["v_DisplacementL", "DisplacementL", "Number"],
    ["v_GVWR", "GVWR", "Text"], ["v_GVWRClass", "GVWRClass", "Text"], ["v_PlantCountry", "PlantCountry", "Text"]]
    .map(([n, k, t]) => scalc(n, t, `If ( IsEmpty ( NHTSAResponse ) ; "" ; JSONGetElement ( NHTSAResponse ; "Results[0].${k}" ) )`)),
  // ---- category ----
  calc("cCategoryKey", "Text", 'Case ( Category = "Passenger Car" ; "passenger_car" ; Category = "Motorcycle" ; "motorcycle" ; Category = "Truck / Van / Bus / Coach" ; "truck_bus" ; Category = "High and Heavy" ; "high_heavy" ; "" )'),
  calc("cIsVehicle", "Number", 'cCategoryKey = "passenger_car" or cCategoryKey = "motorcycle" or cCategoryKey = "truck_bus"', { comment: "Categories that need a decoded VIN." }),
  // ---- VIN checks ----
  calc("cVIN", "Text", "Upper ( Trim ( VIN ) )"),
  calc("cVINFormatOK", "Number", 'Length ( cVIN ) = 17 and Length ( Filter ( cVIN ; "ABCDEFGHJKLMNPRSTUVWXYZ0123456789" ) ) = 17'),
  calc("cVINCheckDigitOK", "Number",
    'If ( not cVINFormatOK ; 0 ; While ( [ i = 1 ; s = 0 ; c = "0123456789ABCDEFGHJKLMNPRSTUVWXYZ" ; t = "012345678912345678123457923456789" ; w = List ( 8 ; 7 ; 6 ; 5 ; 4 ; 3 ; 2 ; 10 ; 0 ; 9 ; 8 ; 7 ; 6 ; 5 ; 4 ; 3 ; 2 ) ] ; i ≤ 17 ; [ s = s + GetAsNumber ( Middle ( t ; Position ( c ; Middle ( cVIN ; i ; 1 ) ; 1 ; 1 ) ; 1 ) ) * GetAsNumber ( GetValue ( w ; i ) ) ; i = i + 1 ] ; Let ( r = Mod ( s ; 11 ) ; Middle ( cVIN ; 9 ; 1 ) = If ( r = 10 ; "X" ; GetAsText ( r ) ) ) ) )'),
  calc("cVINDecoded", "Number", "not IsEmpty ( NHTSAResponse ) and VINDecodedFor = cVIN"),
  calc("cVINBlocking", "Number", "cIsVehicle and ( Length ( cVIN ) ≠ 17 or not cVINDecoded )", { comment: "Same as the web: a 17-character VIN that NHTSA answered is enough." }),
  calc("cVINStatus", "Text",
    'Case ( not cIsVehicle ; "" ; IsEmpty ( cVIN ) ; "Enter the 17-character VIN." ; Length ( cVIN ) ≠ 17 ; "The VIN must have 17 characters (it has " & Length ( cVIN ) & ")." ; not cVINFormatOK ; "The VIN has characters a VIN never uses. I, O and Q are not allowed." ; not IsEmpty ( VINLookupError ) and VINDecodedFor = cVIN ; VINLookupError ; not cVINDecoded ; "Press Decode VIN to look it up with NHTSA." & If ( not cVINCheckDigitOK ; " The check digit (9th character) does not match, so check for a typo first." ; "" ) ; IsEmpty ( v_ModelYear ) or IsEmpty ( v_Make ) ; "NHTSA could not decode this VIN: " & v_ErrorText ; v_ErrorCode ≠ "0" ; "NHTSA decoded it with a warning: " & v_ErrorText ; "Decoded by NHTSA." )'),
  // ---- vehicle classification ----
  calc("cIsBus", "Number", 'PatternCount ( v_VehicleType ; "bus" ) or PatternCount ( v_BodyClass ; "bus" )'),
  calc("cGVWRLbs", "Number", `Let ( [ g1 = While ( [ t = Let ( p = Position ( v_GVWR ; "lb" ; 1 ; 1 ) ; If ( p > 0 ; Left ( v_GVWR ; p - 1 ) ; v_GVWR ) ) ; i = 1 ; n = Length ( t ) ; cur = "" ; mx = 0 ] ; i ≤ n + 1 ; [ ch = Middle ( t ; i ; 1 ) ; d = i ≤ n and Position ( "0123456789,." ; ch ; 1 ; 1 ) > 0 ; mx = If ( not d and cur ≠ "" ; Max ( mx ; GetAsNumber ( Substitute ( cur ; "," ; "" ) ) ) ; mx ) ; cur = If ( d ; cur & ch ; "" ) ; i = i + 1 ] ; If ( Position ( v_GVWR ; "lb" ; 1 ; 1 ) = 0 and PatternCount ( v_GVWR ; "kg" ) ; mx * 2.20462 ; mx ) ) ; g2 = While ( [ t = Let ( p = Position ( v_GVWRClass ; "lb" ; 1 ; 1 ) ; If ( p > 0 ; Left ( v_GVWRClass ; p - 1 ) ; v_GVWRClass ) ) ; i = 1 ; n = Length ( t ) ; cur = "" ; mx = 0 ] ; i ≤ n + 1 ; [ ch = Middle ( t ; i ; 1 ) ; d = i ≤ n and Position ( "0123456789,." ; ch ; 1 ; 1 ) > 0 ; mx = If ( not d and cur ≠ "" ; Max ( mx ; GetAsNumber ( Substitute ( cur ; "," ; "" ) ) ) ; mx ) ; cur = If ( d ; cur & ch ; "" ) ; i = i + 1 ] ; If ( Position ( v_GVWRClass ; "lb" ; 1 ; 1 ) = 0 and PatternCount ( v_GVWRClass ; "kg" ) ; mx * 2.20462 ; mx ) ) ] ; If ( g1 > 0 ; g1 ; g2 ) )`, { comment: "Web getGrossVehicleWeightLbs(): the pound figures before \"lb\" (\"Class 3: 10,001 - 14,000 lb (4,536 - 6,350 kg)\" is 14,000); kg only when no pounds are given." }),
  calc("cIsIncompletePickup", "Number", '( PatternCount ( v_VehicleType ; "incomplete" ) or Left ( v_BodyClass ; 10 ) = "Incomplete" ) and not ( PatternCount ( v_BodyClass ; "cutaway" ) or PatternCount ( v_BodyClass ; "stripped" ) or PatternCount ( v_BodyClass ; "bus" ) or PatternCount ( v_BodyClass ; "motor home" ) ) and cGVWRLbs > 0 and cGVWRLbs ≤ 14000', { comment: "Web isIncompletePickup(): NHTSA lists many chassis-cab pickups (GMC Sierra 3500) as Incomplete. Up to Class 3 they count as pickups." }),
  calc("cIsPickup", "Number", 'PatternCount ( v_BodyClass ; "pickup" ) or cIsIncompletePickup', { comment: "Pickups are passenger cars (flat rate, no dimensions)." }),
  calc("cVinCategory", "Text", 'Let ( [ b = v_BodyClass ; t = v_VehicleType ] ; Case ( IsEmpty ( b & t ) ; "" ; PatternCount ( t ; "motorcycle" ) ; "Motorcycle" ; cIsPickup or PatternCount ( b ; "sport utility" ) or PatternCount ( b ; "SUV" ) or PatternCount ( b ; "minivan" ) ; "Passenger Car" ; PatternCount ( t ; "bus" ) or PatternCount ( t ; "truck" ) or PatternCount ( t ; "incomplete" ) or PatternCount ( b ; "bus" ) or PatternCount ( b ; "van" ) or PatternCount ( b ; "truck" ) or PatternCount ( b ; "incomplete" ) ; "Truck / Van / Bus / Coach" ; PatternCount ( t ; "passenger car" ) or PatternCount ( t ; "multipurpose passenger" ) ; "Passenger Car" ; "" ) )', { comment: "Web getVinCategory(): the vehicle category the VIN belongs to. Pickups, SUVs and minivans are passenger cars; empty when NHTSA does not say (a trailer, for example)." }),
  calc("cAgeCategory", "Text", 'If ( cCategoryKey = "truck_bus" and cIsBus ; "bus_coach" ; cCategoryKey )', { comment: "Web getComplianceCategoryKey(): a bus uses the bus age limit." }),
  calc("cPricingCategory", "Text", "cCategoryKey", { comment: "Same as the web: the category chosen is the category priced." }),
  calc("cCategoryNote", "Text", 'If ( cPricingCategory ≠ cCategoryKey and not IsEmpty ( cCategoryKey ) ; "Priced as " & If ( cPricingCategory = "bus_coach" ; "Bus / Coach" ; "Truck / Van" ) & " because NHTSA lists the body as " & v_BodyClass & "." ; "" )'),
  calc("cDimsRequired", "Number", 'cCategoryKey = "high_heavy" or ( cCategoryKey = "truck_bus" and cVINDecoded )', { comment: "Web: High and Heavy and a decoded Truck / Van / Bus / Coach are priced per cubic meter. Passenger Cars and Motorcycles are flat-rate." }),
  calc("cVehicleTier", "Text", '"Any"', { comment: "Every rate in use is in the Any tier: passenger cars and motorcycles are flat, the rest per cubic meter." }),
  calc("cRateTierLabel", "Text", 'Case ( cRateBasis = "W/M" ; "W/M" ; cRateBasis = "Per CBM" ; "CBM" ; cPricingCategory = "passenger_car" or cPricingCategory = "motorcycle" ; "FLAT" ; Upper ( cVehicleTier ) )'),
  // ---- dimensions ----
  calc("cDimsOK", "Number", "not cDimsRequired or ( DimLength > 0 and DimWidth > 0 and DimHeight > 0 )"),
  calc("cUnitToMeters", "Number", 'If ( DimensionsUnit = "Feet" ; 0.3048 ; 0.0254 )'),
  calc("cCBM", "Number", "Round ( DimLength * cUnitToMeters * DimWidth * cUnitToMeters * DimHeight * cUnitToMeters ; 3 )"),
  calc("cWeightTonnes", "Number", "Round ( WeightLbs * 0.45359237 / 1000 ; 3 )"),
  // ---- names ----
  calc("cRefDate", "Date", "If ( IsEmpty ( SailingDate ) ; If ( IsEmpty ( QuoteDate ) ; Get ( CurrentDate ) ; QuoteDate ) ; SailingDate )"),
  calc("cOriginName", "Text", `Let ( r = ExecuteSQL ( ${sql("SELECT PortName FROM PORTS WHERE PortID = ?")} ; "" ; "" ; OriginPortID ) ; If ( r = "?" ; "" ; r ) )`),
  calc("cDestinationName", "Text", `Let ( r = ExecuteSQL ( ${sql("SELECT PortName FROM PORTS WHERE PortID = ?")} ; "" ; "" ; DestinationPortID ) ; If ( r = "?" ; "" ; r ) )`),
  calc("cCountryName", "Text", `Let ( r = ExecuteSQL ( ${sql("SELECT CountryName FROM COUNTRIES WHERE CountryCode = ?")} ; "" ; "" ; DestinationCountryCode ) ; If ( r = "?" ; "" ; r ) )`),
  calc("cPortInCountry", "Number", `IsEmpty ( DestinationPortID ) or ExecuteSQL ( ${sql("SELECT COUNT(*) FROM PORTS WHERE PortID = ? AND CountryCode = ?")} ; "" ; "" ; DestinationPortID ; DestinationCountryCode ) = "1"`),
  // ---- age rule ----
  calc("cModelAge", "Number", "If ( IsEmpty ( v_ModelYear ) ; \"\" ; Year ( cRefDate ) - v_ModelYear )"),
  calc("cAgeRule", "Text", `If ( IsEmpty ( cContractID ) ; "" ; Let ( r = ExecuteSQL ( ${sql("SELECT COUNT(*), MAX(MaxAgeYears) FROM CONTRACT_RULES WHERE ContractID = ? AND RuleType = 'Vehicle Age' AND CountryCode = ? AND Category = ? AND StartDate <= ? AND EndDate >= ?")} ; "|" ; "" ; cContractID ; DestinationCountryCode ; cAgeCategory ; cRefDate ; cRefDate ) ; If ( r = "?" ; "" ; r ) ) )`),
  calc("cAgeRuleFound", "Number", 'GetAsNumber ( Left ( cAgeRule ; Position ( cAgeRule ; "|" ; 1 ; 1 ) - 1 ) ) > 0'),
  calc("cAgeLimit", "Number", 'Middle ( cAgeRule ; Position ( cAgeRule ; "|" ; 1 ; 1 ) + 1 ; 10 )'),
  calc("cAgeBlocked", "Number", "cIsVehicle and cAgeRuleFound and not IsEmpty ( cAgeLimit ) and not IsEmpty ( cModelAge ) and cModelAge > cAgeLimit"),
  calc("cAgeStatus", "Text",
    'Case ( not cIsVehicle or IsEmpty ( DestinationCountryCode ) ; "" ; not cAgeRuleFound ; "No import age rule is on file for " & cCountryName & "." ; IsEmpty ( cAgeLimit ) ; cCountryName & " has no age limit for this category." ; IsEmpty ( cModelAge ) ; cCountryName & " allows vehicles up to " & cAgeLimit & " years old." ; cAgeBlocked ; cCountryName & " prohibits vehicles older than " & cAgeLimit & " years. This one is " & cModelAge & " years old." ; "Within " & cCountryName & "\'s " & cAgeLimit & "-year limit (vehicle is " & cModelAge & " years old)." )'),
  // ---- special equipment ----
  calc("cSpecialEquipment", "Number", `cCategoryKey = "high_heavy" and not IsEmpty ( CargoType ) and not IsEmpty ( cContractID ) and ExecuteSQL ( ${sql("SELECT COUNT(*) FROM CONTRACT_RULES WHERE ContractID = ? AND RuleType = 'Manual Quote Cargo' AND Category = 'high_heavy' AND CargoType = ? AND StartDate <= ? AND EndDate >= ?")} ; "" ; "" ; cContractID ; CargoType ; cRefDate ; cRefDate ) > 0`),
  calc("cManualQuoteNote", "Text", `If ( not cSpecialEquipment ; "" ; Let ( r = ExecuteSQL ( ${sql("SELECT Requirements FROM CONTRACT_RULES WHERE ContractID = ? AND RuleType = 'Manual Quote Cargo' AND CargoType = ?")} ; "" ; ¶ ; cContractID ; CargoType ) ; If ( r = "?" ; "" ; GetValue ( r ; 1 ) ) ) )`),
  // ---- rate lookup ----
  // ---- service contract (source of every rule) ----
  calc("cContractID", "Text", `If ( not IsEmpty ( ServiceContractID ) ; ServiceContractID ; Let ( r = ExecuteSQL ( ${sql("SELECT ContractID FROM SERVICE_CONTRACTS WHERE Status = 'Active' AND StartDate <= ? AND EndDate >= ? ORDER BY StartDate DESC, AmendmentNumber DESC")} ; "" ; ¶ ; cRefDate ; cRefDate ) ; If ( r = "?" ; "" ; GetValue ( r ; 1 ) ) ) )`),
  calc("cContractRow", "Text", `If ( IsEmpty ( cContractID ) ; "" ; Let ( r = ExecuteSQL ( ${sql("SELECT ContractNumber, ContractName, Status, StartDate, EndDate, InsuranceRatePct, QuoteValidityDays, AllowsNonRunning FROM SERVICE_CONTRACTS WHERE ContractID = ?")} ; "|" ; "" ; cContractID ) ; If ( r = "?" ; "" ; Substitute ( r ; "|" ; ¶ ) ) ) )`),
  calc("cContractNumber", "Text", "GetValue ( cContractRow ; 1 )"),
  calc("cContractName", "Text", "GetValue ( cContractRow ; 2 )"),
  calc("cContractStatus", "Text", "GetValue ( cContractRow ; 3 )"),
  calc("cContractStart", "Date", `Let ( x = GetValue ( cContractRow ; 4 ) ; If ( IsEmpty ( x ) ; "" ; ${iso("x")} ) )`),
  calc("cContractEnd", "Date", `Let ( x = GetValue ( cContractRow ; 5 ) ; If ( IsEmpty ( x ) ; "" ; ${iso("x")} ) )`),
  calc("cInsuranceRate", "Number", "GetAsNumber ( GetValue ( cContractRow ; 6 ) )"),
  calc("cValidityDays", "Number", 'Let ( n = GetAsNumber ( GetValue ( cContractRow ; 7 ) ) ; If ( n > 0 ; n ; 15 ) )'),
  calc("cAllowsNonRunning", "Number", "GetAsNumber ( GetValue ( cContractRow ; 8 ) ) = 1"),
  calc("cContractInForce", "Number", 'not IsEmpty ( cContractRow ) and cContractStatus = "Active" and cContractStart ≤ cRefDate and cContractEnd ≥ cRefDate'),
  calc("cContractStatusText", "Text", 'Case ( IsEmpty ( cContractID ) ; "No service contract is in force on " & GetAsText ( cRefDate ) & "." ; IsEmpty ( cContractRow ) ; "The selected service contract was not found." ; cContractStatus ≠ "Active" ; "Service contract " & cContractNumber & " is " & cContractStatus & ", not Active." ; not cContractInForce ; "Service contract " & cContractNumber & " runs " & GetAsText ( cContractStart ) & " to " & GetAsText ( cContractEnd ) & " and does not cover " & GetAsText ( cRefDate ) & "." ; "Service contract " & cContractNumber & " in force (" & GetAsText ( cContractStart ) & " to " & GetAsText ( cContractEnd ) & ")." )'),
  calc("cRateIDs", "Text", `If ( not cContractInForce ; "" ; Let ( r = ExecuteSQL ( ${sql('SELECT RateID FROM RATES WHERE ContractID = ? AND OriginPortID = ? AND DestinationPortID = ? AND Category = ? AND VehicleTier = ? AND "Condition" IN (\'Either\', ?) AND IsActive = 1 AND StartDate <= ? AND EndDate >= ?')} ; "" ; "" ; cContractID ; OriginPortID ; DestinationPortID ; cPricingCategory ; cVehicleTier ; If ( IsRunning = "No" ; "Non-Running" ; "Running" ) ; cRefDate ; cRefDate ) ; If ( r = "?" ; "" ; r ) ) )`),
  calc("cRateCount", "Number", "ValueCount ( cRateIDs )"),
  calc("cRateID", "Text", 'If ( cRateCount = 1 ; GetValue ( cRateIDs ; 1 ) ; "" )'),
  calc("cRateRow", "Text", `If ( IsEmpty ( cRateID ) ; "" ; Let ( r = ExecuteSQL ( ${sql("SELECT RateBasis, BaseRate, MinimumCharge, EndDate FROM RATES WHERE RateID = ?")} ; "|" ; "" ; cRateID ) ; If ( r = "?" ; "" ; Substitute ( r ; "|" ; ¶ ) ) ) )`),
  calc("cRateBasis", "Text", "GetValue ( cRateRow ; 1 )"),
  calc("cBaseRate", "Number", "GetAsNumber ( GetValue ( cRateRow ; 2 ) )"),
  calc("cMinimumCharge", "Number", "GetAsNumber ( GetValue ( cRateRow ; 3 ) )"),
  calc("cRateEnd", "Date", `Let ( x = GetValue ( cRateRow ; 4 ) ; If ( IsEmpty ( x ) ; "" ; ${iso("x")} ) )`),
  // ---- pricing ----
  calc("cChargeableUnits", "Number", 'Case ( cRateBasis = "W/M" ; Max ( cCBM ; cWeightTonnes ) ; cRateBasis = "Per Metric Ton" ; cWeightTonnes ; cRateBasis = "Per CBM" ; cCBM ; 1 )'),
  calc("cOceanFreight", "Number", "If ( IsEmpty ( cRateID ) ; 0 ; Max ( cChargeableUnits * cBaseRate ; cMinimumCharge ) )"),
  calc("cSurchargeRows", "Text", `If ( IsEmpty ( cRateID ) ; "" ; Let ( r = ExecuteSQL ( ${sql("SELECT SurchargeCode, Description, Basis, Amount FROM SURCHARGES WHERE ( RateID = ? OR ( RateID IS NULL AND ContractID = ? ) ) AND IncludedInFreight = 0 AND StartDate <= ? AND EndDate >= ? ORDER BY SortOrder")} ; "|" ; ¶ ; cRateID ; cContractID ; cRefDate ; cRefDate ) ; If ( r = "?" ; "" ; r ) ) )`),
  calc("cSurchargesTotal", "Number", 'While ( [ n = ValueCount ( cSurchargeRows ) ; i = 1 ; tot = 0 ] ; i ≤ n ; [ row = Substitute ( GetValue ( cSurchargeRows ; i ) ; "|" ; ¶ ) ; b = GetValue ( row ; 3 ) ; a = GetAsNumber ( GetValue ( row ; 4 ) ) ; tot = tot + Case ( b = "Per CBM" ; a * cChargeableUnits ; b = "Percent of Freight" ; cOceanFreight * a / 100 ; a ) ; i = i + 1 ] ; tot )'),
  calc("cSurchargeEnd", "Date", `If ( IsEmpty ( cRateID ) ; "" ; Let ( x = ExecuteSQL ( ${sql("SELECT MIN(EndDate) FROM SURCHARGES WHERE ( RateID = ? OR ( RateID IS NULL AND ContractID = ? ) ) AND IncludedInFreight = 0 AND StartDate <= ? AND EndDate >= ?")} ; "" ; "" ; cRateID ; cContractID ; cRefDate ; cRefDate ) ; If ( x = "?" or IsEmpty ( x ) ; "" ; ${iso("x")} ) ) )`),
  calc("cInsurance", "Number", "Round ( DeclaredValue * cInsuranceRate / 100 ; 2 )"),
  calc("cTotal", "Number", "cOceanFreight + cSurchargesTotal + cInsurance"),
  // ---- status ----
  calc("cQuoteStatus", "Text",
    'Case ( IsEmpty ( cCategoryKey ) ; "Choose a category to begin." ; IsEmpty ( OriginPortID ) or IsEmpty ( DestinationCountryCode ) or IsEmpty ( DestinationPortID ) ; "Choose the origin port, destination country and destination port." ; not cPortInCountry ; "The destination port is not in the selected country. Choose the port again." ; not cContractInForce ; cContractStatusText ; cSpecialEquipment ; "Manual quote required. " & cManualQuoteNote ; cCategoryKey = "high_heavy" and IsEmpty ( CargoType ) ; "Choose a cargo type." ; cVINBlocking ; cVINStatus ; cAgeBlocked ; cAgeStatus ; not cDimsOK ; "Enter length, width and height." ; IsRunning = "No" and not cAllowsNonRunning ; "Service contract " & cContractNumber & " does not accept non-running units." ; cRateCount = 0 ; "Route not available. Service contract " & cContractNumber & " has no active rate for this route and category on " & GetAsText ( cRefDate ) & "." ; cRateCount > 1 ; "More than one active rate matches. An admin needs to fix the overlapping rates." ; "Ready" )'),
  calc("cHeroLine", "Text", '"Quote " & QuoteNumber & "   ·   " & GetAsText ( QuoteDate ) & "   ·   " & cContractStatusText'),
  calc("cIsQuotable", "Number", 'cQuoteStatus = "Ready"'),
  calc("cStatusKind", "Text",
    'Case ( cIsQuotable ; If ( cIsVehicle and v_ErrorCode ≠ "0" ; "warn" ; "ok" ) ; cSpecialEquipment or cAgeBlocked or cRateCount > 1 or not cContractInForce or ( IsRunning = "No" and not cAllowsNonRunning ) or Left ( cQuoteStatus ; 5 ) = "Route" or Left ( cQuoteStatus ; 6 ) = "NHTSA " ; "block" ; "info" )'),
  calc("cValidUntil", "Date",
    'If ( not cIsQuotable ; "" ; Let ( [ a = If ( IsEmpty ( QuoteDate ) ; Get ( CurrentDate ) ; QuoteDate ) + cValidityDays ; b = If ( IsEmpty ( cRateEnd ) ; a ; cRateEnd ) ; c = If ( IsEmpty ( cSurchargeEnd ) ; a ; cSurchargeEnd ) ] ; Min ( a ; b ; c ) ) )'),
  calc("cOceanFreightShown", "Number", 'If ( cIsQuotable ; cOceanFreight ; "" )'),
  calc("cSurchargesShown", "Number", 'If ( cIsQuotable ; cSurchargesTotal ; "" )'),
  calc("cInsuranceShown", "Number", 'If ( cIsQuotable ; cInsurance ; "" )'),
  calc("cTotalShown", "Number", 'If ( cIsQuotable ; cTotal ; "" )'),
  // ---- Schedule B ----
  calc("cScheduleB", "Text",
    'Let ( [ body = v_BodyClass ; vt = v_VehicleType ; fuel = v_FuelType ; cc = If ( v_DisplacementCC > 0 ; v_DisplacementCC ; v_DisplacementL * 1000 ) ; gvwr = cGVWRLbs ; pickup = PatternCount ( body ; "pickup" ) ; truck = PatternCount ( vt ; "truck" ) ; semi = PatternCount ( body ; "tractor" ) ; phev = PatternCount ( fuel ; "plug-in" ) or PatternCount ( fuel ; "phev" ) ; hybrid = PatternCount ( fuel ; "hybrid" ) ; ev = PatternCount ( fuel ; "electric" ) ; diesel = PatternCount ( fuel ; "diesel" ) ; gas = PatternCount ( fuel ; "gasoline" ) ; light = gvwr > 0 and gvwr < 11023 ] ; Case ( IsEmpty ( v_Make ) ; "" ; ev and ( pickup or truck or PatternCount ( body ; "truck" ) ) ; "8704.60.0000 Used Electric Truck" ; ev ; "8703.80.0000 Electric Only (EV)" ; semi ; "8701.21.0080 Used Semi-Tractor" ; ( pickup or truck ) and diesel ; "8704.21.0100 Used Diesel Pickup" ; ( pickup or truck ) and gas and light ; "8704.31.0100 Used Gas Pickup (Light)" ; phev ; "8703.60.0000 Used Plug-in Hybrid" ; hybrid ; "8703.40.0000 Used Gas-Hybrid" ; diesel and cc ≥ 1500 and cc ≤ 2500 ; "8703.32.0050 Used Diesel Car (1.5L-2.5L)" ; gas and cc > 3000 ; "8703.24.0090 Used Gas Car (> 3.0L)" ; gas and cc ≥ 1500 and cc ≤ 3000 ; "8703.23.0090 Used Gas Car (1.5L-3.0L)" ; "Unknown. Confirm with the Census Bureau Schedule B search." ) )'),
  // ---- summary panel ----
  calc("cSummaryJSON", "Text",
    'JSONSetElement ( "{}" ; [ "quoteNumber" ; QuoteNumber ; JSONString ] ; [ "quoteDate" ; GetAsText ( QuoteDate ) ; JSONString ] ; [ "route" ; If ( IsEmpty ( OriginPortID ) or IsEmpty ( DestinationPortID ) ; "" ; cOriginName & " → " & cDestinationName & ", " & cCountryName ) ; JSONString ] ; [ "ready" ; cIsQuotable ; JSONBoolean ] ; [ "status" ; cQuoteStatus ; JSONString ] ; [ "kind" ; cStatusKind ; JSONString ] ; [ "notes" ; List ( cCategoryNote ; If ( cStatusKind = "warn" ; cVINStatus ) ; If ( cIsVehicle and cVINDecoded ; cAgeStatus ) ) ; JSONString ] ; [ "rateBasis" ; cRateBasis ; JSONString ] ; [ "rateTier" ; cRateTierLabel ; JSONString ] ; [ "baseRate" ; cBaseRate + 0 ; JSONNumber ] ; [ "units" ; cChargeableUnits + 0 ; JSONNumber ] ; [ "cbm" ; cCBM + 0 ; JSONNumber ] ; [ "tonnes" ; cWeightTonnes + 0 ; JSONNumber ] ; [ "minimumCharge" ; cMinimumCharge + 0 ; JSONNumber ] ; [ "oceanFreight" ; cOceanFreight + 0 ; JSONNumber ] ; [ "surchargeRows" ; cSurchargeRows ; JSONString ] ; [ "surcharges" ; cSurchargesTotal + 0 ; JSONNumber ] ; [ "insurance" ; cInsurance + 0 ; JSONNumber ] ; [ "insuranceRate" ; cInsuranceRate + 0 ; JSONNumber ] ; [ "declaredValue" ; DeclaredValue + 0 ; JSONNumber ] ; [ "total" ; cTotal + 0 ; JSONNumber ] ; [ "validUntil" ; GetAsText ( cValidUntil ) ; JSONString ] ; [ "contract" ; cContractNumber ; JSONString ] ; [ "contractName" ; cContractName ; JSONString ] ; [ "contractPeriod" ; If ( IsEmpty ( cContractStart ) ; "" ; GetAsText ( cContractStart ) & " to " & GetAsText ( cContractEnd ) ) ; JSONString ] ; [ "isVehicle" ; cIsVehicle ; JSONBoolean ] ; [ "showCargo" ; cDimsRequired and cCBM > 0 ; JSONBoolean ] ; [ "cargoType" ; If ( CargoType = "Other (Describe)" ; CargoDescription ; CargoType ) ; JSONString ] ; [ "vin" ; cVIN ; JSONString ] ; [ "vehicle.year" ; v_ModelYear ; JSONString ] ; [ "vehicle.make" ; v_Make ; JSONString ] ; [ "vehicle.model" ; v_Model ; JSONString ] ; [ "vehicle.body" ; v_BodyClass ; JSONString ] ; [ "vehicle.type" ; v_VehicleType ; JSONString ] ; [ "vehicle.fuel" ; v_FuelType ; JSONString ] ; [ "vehicle.displacement" ; If ( v_DisplacementL > 0 ; Round ( v_DisplacementL ; 1 ) & " L" ; "" ) ; JSONString ] ; [ "vehicle.gvwr" ; v_GVWRClass ; JSONString ] ; [ "vehicle.plant" ; v_PlantCountry ; JSONString ] ; [ "vehicle.schedB" ; cScheduleB ; JSONString ] ; [ "vehicle.nhtsa" ; cVINStatus ; JSONString ] )'),
  calc("cSummaryWebViewer", "Text", `"data:text/html;charset=utf-8," & Substitute ( ${fmString(template)} ; "__DATA__" ; cSummaryJSON )`),
]);

const dataTables = [
  T("CARRIERS", [f("CarrierID", "Text", { notEmpty: true, unique: true }), f("CarrierName", "Text", { notEmpty: true }), f("SCAC", "Text"), f("ContactEmail", "Text"), f("IsActive", "Number", { constant: "1" }), ...auditFields()]),
  T("SERVICE_CONTRACTS", [
    f("ContractID", "Text", { autoCalc: "Get ( UUID )", notEmpty: true, unique: true, comment: "Primary key. Every rate, surcharge and rule belongs to one service contract." }),
    f("CarrierID", "Text", { notEmpty: true }), f("ContractNumber", "Text", { notEmpty: true }), f("ContractName", "Text"),
    f("AmendmentNumber", "Number", { constant: "0" }), f("ParentContractID", "Text"), f("AgreementType", "Text", { constant: "Service Contract" }),
    f("StartDate", "Date", { notEmpty: true }),
    f("EndDate", "Date", { notEmpty: true, validCalc: "EndDate ≥ StartDate", validMsg: "EndDate must be on or after StartDate." }),
    f("DateBasis", "Text", { constant: "Sailing Date" }), f("Status", "Text", { constant: "Draft", comment: "Draft, Active, Expired or Superseded. Only Active contracts quote." }),
    f("Currency", "Text", { constant: "USD" }),
    f("InsuranceRatePct", "Number", { constant: "2", comment: "Insurance charged as a percent of Declared Value." }),
    f("QuoteValidityDays", "Number", { constant: "15", comment: "A quote is valid this many days, or until its rate or a surcharge expires, whichever comes first." }),
    f("AllowsNonRunning", "Number", { constant: "1", comment: "1 = non-running units may be quoted under this contract." }),
    f("BrokerMargin", "Number", { comment: "Stored, not added to quotes (same as the web calculator)." }),
    f("DocFee", "Number", { comment: "Stored, not added to quotes (same as the web calculator)." }),
    f("ContractPDF", "Binary"), f("ApprovedBy", "Text"), f("ApprovedOn", "Date"), f("Notes", "Text"), ...auditFields(),
    calc("cIsInForce", "Number", 'Status = "Active" and StartDate ≤ Get ( CurrentDate ) and EndDate ≥ Get ( CurrentDate )'),
    calc("cDaysRemaining", "Number", 'If ( IsEmpty ( EndDate ) ; "" ; Max ( EndDate - Get ( CurrentDate ) ; 0 ) )'),
    calc("cRateCount", "Number", `ExecuteSQL ( ${sql("SELECT COUNT(*) FROM RATES WHERE ContractID = ? AND IsActive = 1")} ; "" ; "" ; ContractID )`),
    calc("cLaneCount", "Number", `ExecuteSQL ( ${sql("SELECT COUNT(DISTINCT OriginPortID || '>' || DestinationPortID) FROM RATES WHERE ContractID = ? AND IsActive = 1")} ; "" ; "" ; ContractID )`),
    calc("cRuleCount", "Number", `ExecuteSQL ( ${sql("SELECT COUNT(*) FROM CONTRACT_RULES WHERE ContractID = ?")} ; "" ; "" ; ContractID )`),
    calc("cSurchargeCount", "Number", `ExecuteSQL ( ${sql("SELECT COUNT(*) FROM SURCHARGES WHERE ContractID = ?")} ; "" ; "" ; ContractID )`),
    scalc("cHeadline", "Text", 'ContractNumber & If ( IsEmpty ( ContractName ) ; "" ; " · " & ContractName )'),
    calc("cPeriodText", "Text", 'Status & "   ·   " & GetAsText ( StartDate ) & " to " & GetAsText ( EndDate ) & If ( cIsInForce ; "   ·   " & cDaysRemaining & " days left" ; "" )'),
  ]),
  T("RATES", [
    f("RateID", "Text", { autoCalc: "Get ( UUID )", notEmpty: true, unique: true }), f("ContractID", "Text", { notEmpty: true }),
    f("OriginPortID", "Text", { notEmpty: true }), f("DestinationPortID", "Text", { notEmpty: true }), f("Category", "Text", { notEmpty: true }),
    f("VehicleTier", "Text", { constant: "Any" }), f("Condition", "Text", { constant: "Either" }), f("RateBasis", "Text", { notEmpty: true }),
    f("BaseRate", "Number", { notEmpty: true }), f("MinimumCharge", "Number", { constant: "0" }),
    f("MaxLengthM", "Number"), f("MaxWidthM", "Number"), f("MaxHeightM", "Number"), f("MaxWeightKg", "Number"),
    f("StartDate", "Date", { notEmpty: true }), f("EndDate", "Date", { notEmpty: true, validCalc: "EndDate ≥ StartDate", validMsg: "EndDate must be on or after StartDate." }),
    f("TransitDays", "Number"), f("SailingFrequency", "Text"), f("IsActive", "Number", { constant: "1" }), ...auditFields(),
  ]),
  T("SURCHARGES", [
    f("SurchargeID", "Text", { autoCalc: "Get ( UUID )", notEmpty: true, unique: true }), f("ContractID", "Text", { notEmpty: true }), f("RateID", "Text"),
    f("SurchargeCode", "Text", { notEmpty: true }), f("Description", "Text"), f("Basis", "Text", { notEmpty: true }), f("Amount", "Number", { notEmpty: true }),
    f("StartDate", "Date", { notEmpty: true }), f("EndDate", "Date", { notEmpty: true, validCalc: "EndDate ≥ StartDate", validMsg: "EndDate must be on or after StartDate." }),
    f("IncludedInFreight", "Number", { constant: "0" }), f("SortOrder", "Number"), ...auditFields(),
  ]),
  T("PORTS", [
    f("PortID", "Text", { notEmpty: true, unique: true }), f("PortName", "Text", { notEmpty: true }), f("CountryCode", "Text", { notEmpty: true }), f("CountryName", "Text"),
    f("PortRole", "Text", { notEmpty: true }), f("CBPPortCode", "Text"), f("ScheduleKCode", "Text"), f("UNLOCODE", "Text"), f("CoastSide", "Text"),
    f("Notes", "Text"), f("IsActive", "Number", { constant: "1" }),
    scalc("PortLabel", "Text", 'PortName & If ( IsEmpty ( CoastSide ) ; "" ; " (" & CoastSide & ")" )'),
    scalc("vlOriginID", "Text", 'If ( PortRole = "US Origin" and IsActive = 1 ; PortID ; "" )', { comment: "Value list key: US origin ports." }),
    scalc("vlDestinationID", "Text", 'If ( PortRole = "Foreign Destination" and IsActive = 1 ; PortID ; "" )', { comment: "Value list key: destination ports." }),
    scalc("vlDestinationLabel", "Text", 'CountryName & "  ·  " & PortName & If ( IsEmpty ( CoastSide ) ; "" ; " (" & CoastSide & ")" )'),
    ...auditFields(),
  ]),
  T("COUNTRIES", [f("CountryCode", "Text", { notEmpty: true, unique: true }), f("CountryName", "Text", { notEmpty: true }), ...auditFields()]),
  T("CONTRACT_RULES", [
    f("RuleID", "Text", { autoCalc: "Get ( UUID )", notEmpty: true, unique: true }),
    f("ContractID", "Text", { notEmpty: true, comment: "The service contract this rule belongs to." }),
    f("RuleType", "Text", { notEmpty: true, comment: "Vehicle Age or Manual Quote Cargo." }),
    f("CountryCode", "Text", { comment: "Destination country. Empty means every country." }), f("Category", "Text"), f("CargoType", "Text"),
    f("MaxAgeYears", "Number", { comment: "Vehicle Age rules: empty means no limit." }), f("AgeBasis", "Text", { constant: "Model Year" }),
    f("Requirements", "Text"), f("LegalSource", "Text"), f("StartDate", "Date", { notEmpty: true }), f("EndDate", "Date", { notEmpty: true }),
    f("LastVerifiedOn", "Date"), f("VerifiedBy", "Text"), ...auditFields(),
  ]),
];

// ---------- XML ----------
const x = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cdata = (s) => `<![CDATA[${s.replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;
const fieldXml = (tbl, fld, id) => {
  const comment = `<Comment>${x(fld.comment || "")}</Comment>`;
  if (fld.calc) {
    return `<Field id="${id}" dataType="${fld.type}" fieldType="Calculated" name="${x(fld.name)}">` +
      `<Calculation table="${tbl}">${cdata(fld.formula)}</Calculation>${comment}` +
      `<Storage autoIndex="True" index="None" indexLanguage="English" global="False" maxRepetition="1" storeCalculationResults="${fld.stored ? "True" : "False"}"/>` +
      `</Field>`;
  }
  let auto = `<AutoEnter allowEditing="${fld.noEdit || fld.creationValue ? "False" : "True"}"${fld.creationValue ? ` value="${fld.creationValue}"` : ""} constant="${fld.constant !== undefined ? "True" : "False"}" furigana="False" lookup="False" calculation="${fld.autoCalc ? "True" : "False"}"${fld.autoCalc ? ` overwriteExistingValue="${fld.overwrite ? "True" : "False"}" alwaysEvaluate="False"` : ""}>` +
    `<ConstantData>${x(fld.constant !== undefined ? fld.constant : "")}</ConstantData>` +
    (fld.autoCalc ? `<Calculation table="${tbl}">${cdata(fld.autoCalc)}</Calculation>` : "") +
    (fld.serial ? `<Serial generate="OnCreation" nextValue="${fld.serial}" increment="1"/>` : "") +
    `</AutoEnter>`;
  const v = `<Validation message="${fld.validMsg ? "True" : "False"}" maxLength="False" valuelist="False" calculation="${fld.validCalc ? "True" : "False"}" alwaysValidateCalculation="False" type="OnlyDuringDataEntry">` +
    `<NotEmpty value="${fld.notEmpty ? "True" : "False"}"/><Unique value="${fld.unique ? "True" : "False"}"/><Existing value="False"/><StrictValidation value="False"/>` +
    (fld.validCalc ? `<Calculation table="${tbl}">${cdata(fld.validCalc)}</Calculation>` : "") +
    (fld.validMsg ? `<ErrorMessage>${x(fld.validMsg)}</ErrorMessage>` : "") +
    `</Validation>`;
  return `<Field id="${id}" dataType="${fld.type}" fieldType="Normal" name="${x(fld.name)}">${comment}${auto}${v}` +
    `<Storage autoIndex="True" index="None" indexLanguage="English" global="False" maxRepetition="1"/></Field>`;
};
const tableXml = (t) => `<BaseTable name="${t.name}">` + t.fields.map((fl, i) => fieldXml(t.name, fl, i + 1)).join("") + `</BaseTable>`;
const snippet = (inner) => `<?xml version="1.0" encoding="UTF-8"?><fmxmlsnippet type="FMObjectList">${inner}</fmxmlsnippet>`;

fs.writeFileSync(path.join(OUT_XML, "tables-data.xml"), snippet(dataTables.map(tableXml).join("")), "utf8");
fs.writeFileSync(path.join(OUT_XML, "table-quotes.xml"), snippet(tableXml(quotes)), "utf8");
fs.writeFileSync(path.join(OUT_XML, "fields-quotes.xml"), snippet(quotes.fields.map((fl, i) => fieldXml("QUOTES", fl, i + 1)).join("")), "utf8");
console.log("fields: QUOTES", quotes.fields.length, dataTables.map((t) => `${t.name} ${t.fields.length}`).join(", "));

// ---------- JSON-lines data files for the in-file loader (CR line endings) ----------
const writeJsonl = (name, rows) => fs.writeFileSync(path.join(OUT_CSV, name + ".jsonl"),
  rows.map((r) => JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === null || v === undefined ? "" : String(v)])))).join("\r") + "\r", "utf8");
writeJsonl("CARRIERS", carriers); writeJsonl("SERVICE_CONTRACTS", contracts); writeJsonl("COUNTRIES", countries);
writeJsonl("PORTS", ports); writeJsonl("CONTRACT_RULES", countryRules); writeJsonl("RATES", rates); writeJsonl("SURCHARGES", surcharges);

// ---------- scripts (fmxmlsnippet, clipboard class XMSC) ----------
const C = (s) => `<Calculation>${cdata(s)}</Calculation>`;
const S = {
  comment: (t) => `<Step enable="True" id="89" name="# (comment)"><Text>${x(t)}</Text></Step>`,
  setVar: (n, v) => `<Step enable="True" id="141" name="Set Variable"><Value>${C(v)}</Value><Repetition>${C("1")}</Repetition><Name>${n}</Name></Step>`,
  setField: (tbl, fld, v) => `<Step enable="True" id="76" name="Set Field">${C(v)}<Field table="${tbl}" id="0" name="${fld}"/></Step>`,
  setFieldByName: (n, v) => `<Step enable="True" id="147" name="Set Field By Name"><Result>${C(v)}</Result><TargetName>${C(n)}</TargetName></Step>`,
  gotoLayout: (n) => `<Step enable="True" id="6" name="Go to Layout"><LayoutDestination value="SelectedLayout"/><Layout id="0" name="${n}"/></Step>`,
  newRecord: () => `<Step enable="True" id="7" name="New Record/Request"/>`,
  showAll: () => `<Step enable="True" id="23" name="Show All Records"/>`,
  deleteAll: () => `<Step enable="True" id="10" name="Delete All Records"><NoInteract state="True"/></Step>`,
  commit: () => `<Step enable="True" id="75" name="Commit Records/Requests"><NoInteract state="True"/><Option state="False"/><ESSForceCommit state="False"/></Step>`,
  loop: () => `<Step enable="True" id="71" name="Loop"/>`,
  exitLoopIf: (c) => `<Step enable="True" id="72" name="Exit Loop If">${C(c)}</Step>`,
  endLoop: () => `<Step enable="True" id="73" name="End Loop"/>`,
  if: (c) => `<Step enable="True" id="68" name="If">${C(c)}</Step>`,
  elseIf: (c) => `<Step enable="True" id="125" name="Else If">${C(c)}</Step>`,
  else: () => `<Step enable="True" id="69" name="Else"/>`,
  endIf: () => `<Step enable="True" id="70" name="End If"/>`,
  exitScript: (c) => `<Step enable="True" id="103" name="Exit Script">${C(c)}</Step>`,
  errorCapture: (on) => `<Step enable="True" id="86" name="Set Error Capture"><Set state="${on ? "True" : "False"}"/></Step>`,
  freeze: () => `<Step enable="True" id="79" name="Freeze Window"/>`,
  openFile: (pathVar, idVar) => `<Step enable="True" id="191" name="Open Data File"><UniversalPathList>${pathVar}</UniversalPathList><Field>${idVar}</Field></Step>`,
  readFile: (idVar, target) => `<Step enable="True" id="193" name="Read from Data File"><DataSourceType value="2"/>${C(idVar)}<Field>${target}</Field></Step>`,
  closeFile: (idVar) => `<Step enable="True" id="196" name="Close Data File">${C(idVar)}</Step>`,
  performScript: (name, param) => `<Step enable="True" id="1" name="Perform Script">${C(param)}<Script id="0" name="${x(name)}"/></Step>`,
  insertFromURL: (target, url) => `<Step enable="True" id="160" name="Insert from URL"><NoInteract state="True"/><DontEncodeURL state="False"/><SelectAll state="True"/><VerifySSLCertificates state="True"/><CURLOptions>${C('""')}</CURLOptions>${C(url)}<Field>${target}</Field></Step>`,
  dialog: (title, msg) => `<Step enable="True" id="87" name="Show Custom Dialog"><Title>${C(title)}</Title><Message>${C(msg)}</Message><Buttons><Button CommitState="True">${C('"OK"')}</Button><Button CommitState="False"/><Button CommitState="False"/></Buttons></Step>`,
  gotoField: (tbl, fld) => `<Step enable="True" id="17" name="Go to Field"><SelectAll state="False"/><Field table="${tbl}" id="0" name="${fld}"/></Step>`,
  refresh: () => `<Step enable="True" id="80" name="Refresh Window"><Option state="False"/><FlushSQLData state="True"/></Step>`,
};
const script = (name, steps, folder = false) => `<Script includeInMenu="${folder ? "False" : "True"}" runFullAccess="False" id="0" name="${x(name)}">${steps.join("")}</Script>`;

const loadTable = script("Admin · Load Table", [
  S.comment("Loads one table from filemaker/import/<TABLE>.jsonl (one JSON object per line). Replaces the table's records."),
  S.comment("Parameter: the table name. The current layout must already be that table's layout."),
  S.setVar("$table", "Get ( ScriptParameter )"),
  S.setVar("$path", 'Let ( p = Get ( FilePath ) ; Left ( p ; Position ( p ; "/" ; Length ( p ) ; -1 ) ) ) & "import/" & $table & ".jsonl"'),
  S.errorCapture(true),
  S.openFile("$path", "$fid"),
  S.if("Get ( LastError ) ≠ 0"),
  S.exitScript('"Could not open " & $path'),
  S.endIf(),
  S.readFile("$fid", "$text"),
  S.closeFile("$fid"),
  S.showAll(), S.deleteAll(),
  S.setVar("$n", "ValueCount ( $text )"),
  S.setVar("$i", "0"),
  S.loop(),
  S.setVar("$i", "$i + 1"),
  S.exitLoopIf("$i > $n"),
  S.setVar("$line", "GetValue ( $text ; $i )"),
  S.if("not IsEmpty ( $line )"),
  S.newRecord(),
  S.setVar("$keys", 'JSONListKeys ( $line ; "" )'),
  S.setVar("$k", "0"),
  S.loop(),
  S.setVar("$k", "$k + 1"),
  S.exitLoopIf("$k > ValueCount ( $keys )"),
  S.setVar("$key", "GetValue ( $keys ; $k )"),
  S.setFieldByName('$table & "::" & $key', 'JSONGetElement ( $line ; $key )'),
  S.endLoop(),
  S.commit(),
  S.endIf(),
  S.endLoop(),
  S.exitScript('$table & ": " & Get ( FoundCount ) & " records"'),
], true);

const loadAll = script("Admin · Load Contract Data", [
  S.comment("Reloads the service contract, its rules, rates and surcharges, and the port lists from filemaker/import/*.jsonl."),
  S.comment("Run filemaker/build/generate.js first to refresh those files from jms-data.js."),
  S.freeze(),
  S.setVar("$log", '""'),
  ...["CARRIERS", "SERVICE_CONTRACTS", "COUNTRIES", "PORTS", "CONTRACT_RULES", "RATES", "SURCHARGES"].flatMap((t) => [
    S.gotoLayout(t), S.performScript("Admin · Load Table", `"${t}"`), S.setVar("$log", "List ( $log ; Get ( ScriptResult ) )"),
  ]),
  S.gotoLayout("QUOTES"),
  S.dialog('"Contract data loaded"', "$log"),
]);

const matchCategory = script("VIN · Match Category", [
  S.comment("Web applyVinLogic(): the decoded VIN decides the vehicle category. A pickup, SUV or minivan chosen as Truck / Van / Bus / Coach or Motorcycle moves to Passenger Car, and so on."),
  S.if('QUOTES::cIsVehicle and QUOTES::cVINDecoded and not IsEmpty ( QUOTES::cVinCategory ) and QUOTES::Category ≠ QUOTES::cVinCategory'),
  S.setField("QUOTES", "Category", "QUOTES::cVinCategory"),
  S.setField("QUOTES", "VINCategoryNote", '"Category changed to " & QUOTES::cVinCategory & " to match the VIN."'),
  S.if("not QUOTES::cDimsRequired"),
  S.setField("QUOTES", "DimLength", '""'),
  S.setField("QUOTES", "DimWidth", '""'),
  S.setField("QUOTES", "DimHeight", '""'),
  S.setField("QUOTES", "WeightLbs", '""'),
  S.setField("QUOTES", "DimensionsUnit", '"Inches"'),
  S.endIf(),
  S.endIf(),
]);

const decode = script("Decode VIN", [
  S.comment("Looks the VIN up with the NHTSA vPIC decoder (the authority for year, make, model, body and type)."),
  S.commit(),
  S.setVar("$vin", "QUOTES::cVIN"),
  S.if("not QUOTES::cIsVehicle"),
  S.exitScript('""'),
  S.endIf(),
  S.if("Length ( $vin ) ≠ 17"),
  S.exitScript('""'),
  S.endIf(),
  S.setField("QUOTES", "VINCategoryNote", '""'),
  S.errorCapture(true),
  S.insertFromURL("$json", '"https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/" & $vin & "?format=json"'),
  S.setVar("$err", "Get ( LastError )"),
  S.errorCapture(false),
  S.if('$err ≠ 0 or Left ( JSONGetElement ( $json ; "Results[0].VIN" ) ; 1 ) = "?" or IsEmpty ( JSONGetElement ( $json ; "Results[0].VIN" ) )'),
  S.setField("QUOTES", "VINLookupError", '"The NHTSA lookup did not complete (error " & $err & "). Check the internet connection and press Decode VIN again."'),
  S.setField("QUOTES", "VINDecodedFor", "$vin"),
  S.else(),
  S.setField("QUOTES", "NHTSAResponse", "$json"),
  S.setField("QUOTES", "VINDecodedFor", "$vin"),
  S.setField("QUOTES", "VINDecodedOn", "Get ( CurrentTimestamp )"),
  S.setField("QUOTES", "VINLookupError", '""'),
  S.performScript("VIN · Match Category", '""'),
  S.endIf(),
  S.commit(),
  S.refresh(),
]);

const newQuote = script("New Quote", [
  S.gotoLayout("QUOTES"),
  S.newRecord(),
  S.commit(),
]);

const vinExit = script("VIN · On Exit", [
  S.comment("Layout trigger on the VIN field: decode automatically once 17 valid characters are entered."),
  S.if("QUOTES::cIsVehicle and Length ( QUOTES::cVIN ) = 17 and not QUOTES::cVINDecoded"),
  S.performScript("Decode VIN", '""'),
  S.endIf(),
]);

fs.writeFileSync(path.join(OUT_XML, "scripts.xml"), snippet(loadTable + loadAll + matchCategory + decode + newQuote + vinExit), "utf8");
console.log("scripts written");

// ---------- value lists (clipboard class XMVL) ----------
// Same options and order as the web's machinery-type select. Its <optgroup> headers are the all-capital lines
// (picking one empties the field), with "-" dividers between groups.
const CARGO = ["Select cargo type", "COMMERCIAL & TRANSPORT (HYBRID LOGIC)", "Box Truck (14ft - 26ft)", "Step Van (Delivery)", "Cargo Van / Sprinter", "School Bus (Short)", "School Bus (Full Size)", "Semi-Tractor (Day Cab)", "Semi-Tractor (Sleeper)", "Dump Truck", "-",
  "CONSTRUCTION MACHINERY (CBM LOGIC)", "Excavator (Mini/Compact)", "Excavator (Full Size/Standard)", "Bulldozer (Crawler)", "Wheel Loader", "Backhoe Loader", "Skid Steer (Bobcat style)", "Motor Grader", "Road Roller / Compactor", "Telehandler (Reach Forklift)", "Forklift (Standard Industrial)", "-",
  "SPECIAL EQUIPMENT (MANUAL REVIEW)", "Crane (Mobile/All-Terrain)", "Drilling Rig", "Concrete Pump Truck", "Agriculture Tractor (With Attachments)", "-", "Other (Describe)"];
const vlCustom = (name, values) => `<ValueList id="0" name="${x(name)}"><Source value="Custom"/><CustomValues><Text>${x(values.join("\r"))}</Text></CustomValues></ValueList>`;
const vlField = (name, tbl, f1, f2, showOnlySecond = true) => `<ValueList id="0" name="${x(name)}"><Source value="Field"/><PrimaryField show="${f2 && showOnlySecond ? "False" : "True"}" sort="${f2 ? "False" : "True"}"><Field table="${tbl}" id="0" name="${f1}"/></PrimaryField>` +
  (f2 ? `<SecondaryField show="True" sort="True"><Field table="${tbl}" id="0" name="${f2}"/></SecondaryField>` : "") + `<ShowRelated value="False"/></ValueList>`;
fs.writeFileSync(path.join(OUT_XML, "valuelists.xml"), snippet([
  vlCustom("Categories", ["Passenger Car", "Motorcycle", "Truck / Van / Bus / Coach", "High and Heavy"]),
  vlCustom("Units", ["Inches", "Feet"]),
  vlCustom("YesNo", ["Yes", "No"]),
  vlCustom("Cargo Types", CARGO),
  vlCustom("Contract Status", ["Draft", "Active", "Expired", "Superseded"]),
  vlCustom("Rule Types", ["Vehicle Age", "Manual Quote Cargo"]),
  // Custom list so the order matches the web select (field-based lists can only sort A-Z).
  vlCustom("Origin Ports", ["Select origin", ...D.originPorts.map((p) => p.label)]),
  // Same order as the web: country names A-Z after "Select country".
  vlCustom("Destination Countries", ["Select country", ...[...new Set(D.destinationPorts.map((p) => D.countries[p.countryKey]))].sort((a, b) => a.localeCompare(b))]),
  vlField("Destination Ports", "PORTS", "vlDestinationID", "vlDestinationLabel"),
  vlField("Service Contracts", "SERVICE_CONTRACTS", "ContractID", "cHeadline"),
].join("")), "utf8");

// ---------- sample quotes (reference cases from the web calculator) ----------
const sample = (label, fields, decode) => [
  S.newRecord(),
  ...Object.entries(fields).map(([k, v]) => S.setField("QUOTES", k, typeof v === "number" ? String(v) : JSON.stringify(v))),
  S.commit(),
  ...(decode ? [S.performScript("Decode VIN", '""')] : []),
];
const samples = script("Admin · Create Sample Quotes", [
  S.comment("Creates the two reference quotes. Expected totals from the web calculator: $1,252.00 and $3,900.99."),
  S.gotoLayout("QUOTES"),
  ...sample("car", { CustomerName: "Sample · Passenger Car", Category: "Passenger Car", OriginPort: "Newark, NJ", DestinationCountry: "Dominican Republic", DestinationPort: "Rio Haina", VIN: "1HGCM82633A004352", DeclaredValue: 10000 }, true),
  ...sample("excavator", { CustomerName: "Sample · Excavator", Category: "High and Heavy", OriginPort: "Newark, NJ", DestinationCountry: "Dominican Republic", DestinationPort: "Rio Haina", CargoType: "Excavator (Full Size/Standard)", DimensionsUnit: "Inches", DimLength: 240, DimWidth: 96, DimHeight: 120, WeightLbs: 20000, DeclaredValue: 50000 }, false),
]);
fs.writeFileSync(path.join(OUT_XML, "script-samples.xml"), snippet(samples), "utf8");

// ---------- web-identical layout support (fields-web.xml, scripts-web.xml, valuelists-web.xml) ----------
// The web calculator prices High and Heavy by cubic meters only (its weight input is not used), so high_heavy rates use "Per CBM" above.
const webFields = [
  calc("wStep1OK", "Number", "not IsEmpty ( cCategoryKey ) and not IsEmpty ( OriginPortID ) and not IsEmpty ( DestinationCountryCode ) and not IsEmpty ( DestinationPortID )", { comment: "Web: Step 2 is dimmed until origin, destination country, destination port and category are chosen." }),
  calc("wVehicleDims", "Number", 'cIsVehicle and cDimsRequired and cVINDecoded', { comment: "Web: the vehicle dimensions show once the decoded VIN needs them (see cDimsRequired)." }),
  calc("wCategoryNote", "Text", 'If ( cIsVehicle and cVINDecoded ; VINCategoryNote ; "" )', { comment: "Web: the \"Category changed to ... to match the VIN.\" note." }),
  calc("wAgeAlert", "Number", "cIsVehicle and cVINDecoded and cAgeBlocked"),
  calc("wStep2OK", "Number", 'wStep1OK and ( ( cIsVehicle and Length ( cVIN ) = 17 and cVINDecoded and not cAgeBlocked and ( not wVehicleDims or ( DimLength > 0 and DimWidth > 0 and DimHeight > 0 ) ) ) or ( cCategoryKey = "high_heavy" and not IsEmpty ( CargoType ) and DimLength > 0 and DimWidth > 0 and DimHeight > 0 ) )', { comment: "Web isQuoteReady(): Step 3 is dimmed until this is true." }),
  calc("wState", "Text", 'Case ( cIsVehicle ; "veh" & If ( wAgeAlert ; 1 ; 0 ) & If ( IsEmpty ( wCategoryNote ) ; 0 ; 1 ) & If ( wVehicleDims ; 1 ; 0 ) ; cCategoryKey = "high_heavy" ; Case ( CargoType = "Other (Describe)" ; "machDesc" ; cSpecialEquipment ; "machAlert" ; "mach" ) ; "none" )', { comment: "Which Step 2 arrangement the layout shows (objects hide by this value)." }),
  calc("wVINStatus", "Text", 'Case ( Length ( cVIN ) ≠ 17 ; "Enter a full VIN to auto-fill details." ; cVINDecoded ; "VIN decoded successfully." ; not IsEmpty ( VINLookupError ) and VINDecodedFor = cVIN ; "Could not decode VIN. Check and try again." ; "Looking up VIN details..." )'),
  calc("wAgeAlertText", "Text", 'If ( IsEmpty ( cCountryName ) ; "This destination" ; cCountryName ) & " prohibits vehicles older than " & cAgeLimit & " years."'),
  calc("wCBM", "Text", 'Let ( [ n = cCBM ; t = If ( IsEmpty ( DimLength ) and IsEmpty ( DimWidth ) and IsEmpty ( DimHeight ) ; "0.00" ; Int ( n ) & "." & Right ( "000" & Round ( Mod ( n ; 1 ) * 1000 ; 0 ) ; 3 ) ) ] ; TextStyleAdd ( t ; Bold ) & TextColor ( TextSize ( " m³" ; 14 ) ; RGB ( 100 ; 116 ; 139 ) ) )'),
  calc("wRoute", "Text", `Let ( [ o = ExecuteSQL ( ${sql("SELECT PortName, CBPPortCode FROM PORTS WHERE PortID = ?")} ; "|" ; "" ; OriginPortID ) ; d = ExecuteSQL ( ${sql("SELECT PortName, ScheduleKCode FROM PORTS WHERE PortID = ?")} ; "|" ; "" ; DestinationPortID ) ; ok = not ( IsEmpty ( o ) or o = "?" ) ; dk = not ( IsEmpty ( d ) or d = "?" ) ; on = If ( ok ; GetValue ( Substitute ( o ; "|" ; ¶ ) ; 1 ) ; "-" ) ; oc = If ( ok ; GetValue ( Substitute ( o ; "|" ; ¶ ) ; 2 ) ; "-" ) ; dn = If ( dk ; GetValue ( Substitute ( d ; "|" ; ¶ ) ; 1 ) ; "-" ) ; sk = If ( dk ; Filter ( GetValue ( Substitute ( d ; "|" ; ¶ ) ; 2 ) ; "0123456789" ) ; "" ) ; dl = If ( IsEmpty ( cCountryName ) ; dn ; If ( dk ; dn & ", " & cCountryName ; cCountryName ) ) ] ; on & " (Port " & oc & ") → " & dl & " (Port " & If ( Length ( sk ) = 5 ; sk ; "-" ) & ")" )`),
  calc("wCargoLine", "Text", 'If ( cCategoryKey ≠ "high_heavy" or IsEmpty ( CargoType ) ; "-" ; If ( CargoType = "Other (Describe)" ; "Other - " & If ( IsEmpty ( CargoDescription ) ; "Description required" ; CargoDescription ) ; CargoType ) )'),
  calc("wAsideJSON", "Text", 'JSONSetElement ( "{}" ; [ "ready" ; cIsQuotable and wStep2OK and not cSpecialEquipment ; JSONBoolean ] ; [ "cat" ; cPricingCategory ; JSONString ] ; [ "catLabel" ; Category ; JSONString ] ; [ "rateBasis" ; cRateBasis ; JSONString ] ; [ "tier" ; cVehicleTier ; JSONString ] ; [ "vinTier" ; If ( cCategoryKey = "truck_bus" ; "CBM" ; "FLAT" ) ; JSONString ] ; [ "incompletePickup" ; cIsIncompletePickup ; JSONBoolean ] ; [ "mach.year" ; MachYear ; JSONString ] ; [ "mach.makeModel" ; Trim ( MachMake & " " & MachModel ) ; JSONString ] ; [ "baseRate" ; cBaseRate + 0 ; JSONNumber ] ; [ "cbm" ; cCBM + 0 ; JSONNumber ] ; [ "surchargeRows" ; cSurchargeRows ; JSONString ] ; [ "declaredValue" ; DeclaredValue + 0 ; JSONNumber ] ; [ "route" ; wRoute ; JSONString ] ; [ "cargoType" ; wCargoLine ; JSONString ] ; [ "decoded" ; cIsVehicle and cVINDecoded ; JSONBoolean ] ; [ "vehicle.year" ; v_ModelYear ; JSONString ] ; [ "vehicle.make" ; v_Make ; JSONString ] ; [ "vehicle.model" ; v_Model ; JSONString ] ; [ "vehicle.body" ; v_BodyClass ; JSONString ] ; [ "vehicle.type" ; v_VehicleType ; JSONString ] ; [ "vehicle.fuel" ; v_FuelType ; JSONString ] ; [ "vehicle.cc" ; v_DisplacementCC ; JSONString ] ; [ "vehicle.liters" ; v_DisplacementL ; JSONString ] ; [ "vehicle.gvwr" ; v_GVWR ; JSONString ] ; [ "vehicle.gvwrClass" ; v_GVWRClass ; JSONString ] ; [ "vehicle.plant" ; v_PlantCountry ; JSONString ] ; [ "vehicle.schedB" ; cScheduleB ; JSONString ] )'),
  calc("wAsideViewer", "Text", `"data:text/html;charset=utf-8," & Substitute ( ${fmString(template)} ; "__DATA__" ; wAsideJSON )`),
];
fs.writeFileSync(path.join(OUT_XML, "fields-web.xml"), snippet(webFields.map((fl, i) => fieldXml("QUOTES", fl, 900 + i)).join("")), "utf8");

const vinModify = script("VIN · On Modify", [
  S.comment("OnObjectModify trigger on the VIN field. Same as the web: once 17 characters are typed, look the VIN up."),
  S.setVar("$v", "Upper ( Trim ( Get ( ActiveFieldContents ) ) )"),
  S.if("Length ( $v ) = 17"),
  S.commit(),
  S.if("QUOTES::cIsVehicle and not QUOTES::cVINDecoded"),
  S.performScript("Decode VIN", '""'),
  S.endIf(),
  S.gotoField("QUOTES", "VIN"),
  S.endIf(),
]);
const countryChange = script("Destination Country · On Change", [
  S.comment("OnObjectModify trigger on Destination Country. Same as the web: a new country clears the port so it is chosen again."),
  S.setField("QUOTES", "DestinationPort", '""'),
  S.commit(),
]);
const categoryPick = script("Category · Choose", [
  S.comment("Category buttons. Sets the category and leaves the active field, so a field the new category hides (like the VIN) is not left on screen."),
  S.setVar("$wasMachinery", 'QUOTES::cCategoryKey = "high_heavy"'),
  S.setField("QUOTES", "Category", "Get ( ScriptParameter )"),
  S.setField("QUOTES", "VINCategoryNote", '""'),
  S.performScript("VIN · Match Category", '""'),
  S.if('QUOTES::cCategoryKey ≠ "high_heavy"'),
  S.comment("Web updateMachinerySelectionState(): leaving High and Heavy clears the cargo type and description."),
  S.setField("QUOTES", "CargoType", '""'),
  S.setField("QUOTES", "CargoDescription", '""'),
  S.setField("QUOTES", "MachYear", '""'),
  S.setField("QUOTES", "MachMake", '""'),
  S.setField("QUOTES", "MachModel", '""'),
  S.setField("QUOTES", "MachSerial", '""'),
  S.endIf(),
  S.if('$wasMachinery ≠ ( QUOTES::cCategoryKey = "high_heavy" ) or not QUOTES::cDimsRequired'),
  S.comment("The web keeps separate vehicle and machinery dimensions and clears them when the category no longer needs them; here they share fields."),
  S.setField("QUOTES", "DimLength", '""'),
  S.setField("QUOTES", "DimWidth", '""'),
  S.setField("QUOTES", "DimHeight", '""'),
  S.setField("QUOTES", "WeightLbs", '""'),
  S.setField("QUOTES", "DimensionsUnit", '"Inches"'),
  S.endIf(),
  S.commit(),
]);
const calcBtn = script("Calculate Quote", [
  S.comment("The quote recalculates on its own; this saves the record and refreshes the summary, like the web button."),
  S.commit(),
  S.refresh(),
]);
fs.writeFileSync(path.join(OUT_XML, "scripts-web.xml"), snippet(vinModify + countryChange + categoryPick + calcBtn), "utf8");
// "Destination Ports" is a calculated value list (FileMaker: Use calculated value list). Same order as the web:
// Pacific ports, a divider, Atlantic ports; countries without coast sides keep the data order.
const DEST_PORTS_VL = `Let ( [ c = QUOTES::DestinationCountryCode ; q = "SELECT PortName FROM PORTS WHERE PortRole = 'Foreign Destination' AND IsActive = 1 AND CountryCode = ? AND " ; f = Case ( IsEmpty ( c ) ; "" ; 1 ) ; p = ExecuteSQL ( q & "CoastSide = 'Pacific'" ; "" ; "" ; c ) ; a = ExecuteSQL ( q & "CoastSide = 'Atlantic'" ; "" ; "" ; c ) ; n = ExecuteSQL ( q & "CoastSide IS NULL" ; "" ; "" ; c ) ; p = If ( p = "?" ; "" ; p ) ; a = If ( a = "?" ; "" ; a ) ; n = If ( n = "?" ; "" ; n ) ] ; List ( "Select port" ; If ( f ; List ( p ; If ( not IsEmpty ( p ) and not IsEmpty ( a ) ; "-" ) ; a ; n ) ) ) )`;
fs.writeFileSync(path.join(OUT_XML, "valuelist-destination-ports.txt"), DEST_PORTS_VL + "\n", "utf8");
// "Years" is a calculated value list too: "Select year", then next model year down to 1950 (web machinery-year).
const YEARS_VL = `List ( "Select year" ; While ( [ y = Year ( Get ( CurrentDate ) ) + 1 ; out = "" ] ; y ≥ 1950 ; [ out = List ( out ; y ) ; y = y - 1 ] ; out ) )`;
fs.writeFileSync(path.join(OUT_XML, "valuelist-years.txt"), YEARS_VL + "\n", "utf8");
console.log("web support written", webFields.length);
