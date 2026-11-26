// Script à coller UNE FOIS dans Google Ads (Outils > Actions groupées > Scripts), planifié « Tous les jours ».
// Il lit les chiffres des campagnes des 90 derniers jours et les envoie à l'adresse secrète de l'espace dans le CRM.
// Aucun jeton développeur Google, aucune validation Google : le script tourne dans le compte Google Ads du client.

export const GOOGLE_ADS_SCRIPT_DAYS = 90

export function googleAdsScript(url: string): string {
  return `// Flowproodz : envoie chaque jour les statistiques de vos campagnes Google Ads à votre CRM.
// Ne modifiez pas l'adresse ci-dessous : elle est secrète et propre à votre espace.
var CRM_URL = ${JSON.stringify(url)};
var DAYS = ${GOOGLE_ADS_SCRIPT_DAYS};

function main() {
  var account = AdsApp.currentAccount();
  var tz = account.getTimeZone();
  var now = new Date();
  var from = Utilities.formatDate(new Date(now.getTime() - (DAYS - 1) * 86400000), tz, "yyyy-MM-dd");
  var to = Utilities.formatDate(now, tz, "yyyy-MM-dd");
  var query = "SELECT campaign.id, campaign.name, segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions " +
    "FROM campaign WHERE segments.date BETWEEN '" + from + "' AND '" + to + "' AND metrics.impressions > 0";
  var it = AdsApp.search(query);
  var rows = [];
  while (it.hasNext()) {
    var r = it.next();
    rows.push({
      id: String(r.campaign.id),
      name: String(r.campaign.name),
      date: String(r.segments.date),
      cost: Number(r.metrics.costMicros || 0) / 1000000,
      impressions: Number(r.metrics.impressions || 0),
      clicks: Number(r.metrics.clicks || 0),
      conversions: Number(r.metrics.conversions || 0)
    });
  }
  var res = UrlFetchApp.fetch(CRM_URL, {
    method: "post",
    contentType: "application/json",
    muteHttpExceptions: true,
    payload: JSON.stringify({ customerId: account.getCustomerId(), accountName: account.getName(), currency: account.getCurrencyCode(), from: from, to: to, rows: rows })
  });
  Logger.log("CRM : " + res.getResponseCode() + " " + res.getContentText());
  if (res.getResponseCode() !== 200) throw new Error("Le CRM a refusé les statistiques : " + res.getContentText());
}
`
}
