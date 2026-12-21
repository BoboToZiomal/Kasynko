// ═══════════════════════════════════════════════════════════════
//  Diabełskie Kasyno – połączenie z bazą danych Supabase
//
//  Wklej tutaj dane swojego projektu Supabase
//  (Project Settings → API / API Keys):
//   • supabaseUrl – „Project URL”, np. https://abcdefghijkl.supabase.co
//   • supabaseKey – klucz „publishable” (sb_publishable_…) albo starszy „anon public” (eyJ…)
//
//  Te dwa klucze są publiczne z założenia – można je trzymać w repozytorium.
//  NIGDY nie wklejaj tu klucza „secret” ani „service_role”!
// ═══════════════════════════════════════════════════════════════
// Lokalna kopia używa bazy testowej: na tym komputerze (localhost, 127.0.0.1) i na telefonie w tej samej sieci domowej
// (192.168.x.x, 10.x.x.x, 172.16–31.x.x). Każdy inny adres, także strona publiczna, używa prawdziwej bazy.
window.DK_CONFIG = /^(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/.test(location.hostname) ? {
  supabaseUrl: 'https://tgzpqupijwusmhubupwt.supabase.co',
  supabaseKey: 'sb_publishable_XvUSnUhyFL3aTRhRcPdudw_1FS8F2iC',
  // Starsze lokalne kopie zapisywały sesję z publicznej bazy pod dk.token.
  sessionKey: 'dk.token.tgzpqupijwusmhubupwt',
} : {
  supabaseUrl: 'https://ozktythoxaxobrvgkiia.supabase.co',
  supabaseKey: 'sb_publishable_hU1ih4-gT7RKqHzzUcxMTg_o9-4bus7',
};
