// Conexión a la nube (Supabase).
// Déjalo vacío para usar el modo local (los datos quedan solo en este navegador).
// Ambos valores están en Supabase → Project Settings → API (o Connect → App Frameworks).
// La clave es la PÚBLICA ("anon" o "publishable"). Nunca pongas aquí la "service_role" / "secret".
window.SMR_CONFIG = {
  supabaseUrl: '',   // ej: 'https://abcdefghijkl.supabase.co'
  supabaseKey: '',   // ej: 'eyJhbGciOi...' o 'sb_publishable_...'
};
