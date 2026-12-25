#!/bin/bash
# Arma la demo en vivo de Aforia en demo/dist/ a partir del código real más la nube simulada de las pruebas.
# Uso: bash demo/armar.sh   (luego se sube demo/dist/ como página; ver demo/LEEME.md)
set -e
R=$(cd "$(dirname "$0")/.." && pwd); O=$R/demo/dist
rm -rf "$O"; mkdir -p "$O/demo/mocks" "$O/js/vendor" "$O/vendor/three-0.170.0/addons/controls" "$O/vendor/three-0.170.0/addons/renderers" "$O/supabase/functions/aforia-mesa"
cp "$R/demo/pagina.html" "$O/index.html"; cp "$R/demo/arranque.js" "$O/demo/boot.js"
echo "window.SMR_CONFIG = window.SMR_CONFIG || { supabaseUrl: 'https://demo.aforia', supabaseKey: 'demo' };" > "$O/config.js"
cp "$R"/js/*.js "$O/js/"; cp "$R/js/vendor/qrcode.js" "$O/js/vendor/"
cp "$R/vendor/three-0.170.0/three.module.js" "$O/vendor/three-0.170.0/"
cp "$R/vendor/three-0.170.0/addons/controls/OrbitControls.js" "$O/vendor/three-0.170.0/addons/controls/"
cp "$R/vendor/three-0.170.0/addons/renderers/CSS2DRenderer.js" "$O/vendor/three-0.170.0/addons/renderers/"
cp "$R/vendor/LICENSE-three.txt" "$O/vendor/"
cp "$R/supabase/functions/aforia-mesa/nucleo.js" "$R/supabase/functions/aforia-mesa/inventario.js" "$O/supabase/functions/aforia-mesa/"
for f in boletas-mock mesa-mock mercadopago-mock supabase-mock; do cp "$R/tests/mocks/$f.js" "$O/demo/mocks/"; done
# La función simulada carga la lógica real con una ruta relativa a la demo.
python3 - "$O/demo/mocks/mesa-mock.js" <<'PY'
import sys; p=sys.argv[1]; s=open(p).read()
a="import('/supabase/functions/aforia-mesa/nucleo.js')"; assert s.count(a)==1, 'mesa-mock.js cambió: revisa la ruta de nucleo.js'
s=s.replace(a,"import(new URL('supabase/functions/aforia-mesa/nucleo.js', document.baseURI).href)"); open(p,'w').write(s)
PY
# El panel (app.html) y el celular (mesa.html) son los reales, con la nube simulada cargada primero.
HEAD='<script src="demo/boot.js"></script><script src="demo/mocks/boletas-mock.js"></script><script src="demo/mocks/mesa-mock.js"></script><script src="demo/mocks/mercadopago-mock.js"></script><script src="demo/mocks/supabase-mock.js"></script>'
for par in "SMR.html app.html" "mesa.html mesa.html"; do set -- $par
python3 - "$R/$1" "$O/$2" "$HEAD" <<'PY'
import sys; s=open(sys.argv[1]).read(); i=s.index('<head>')+len('<head>'); open(sys.argv[2],'w').write(s[:i]+sys.argv[3]+s[i:])
PY
done
echo "Demo lista en $O ($(find "$O" -type f | wc -l) archivos)"
