#!/bin/bash
# Regenera TODO lo derivado de los catalogos, en el orden correcto.
#
# El experto, la semejanza y la coherencia se calculan sobre el catalogo:
# si se regenera un catalogo y se olvida esto, las señales quedan viejas
# SIN AVISAR -- que es peor que no tenerlas, porque nadie lo nota.
set -e
cd "$(dirname "$0")/.."
PHP=/opt/cpanel/ea-php84/root/usr/bin/php

for CARGO in PRESIDENTE ALCALDE REPRESENTANTE; do
  echo "== $CARGO"
  $PHP -d memory_limit=1536M php/build_unidades.php "$CARGO" 2>/dev/null | tail -1
done

for E in pa2024 pa2024-alcalde pa2024-representante; do
  echo "-- señales de $E"
  python3 php/experto.py    "data/unidades_$E.json" "data/experto/$E.json"    | tail -1
  python3 php/semejanza.py  "data/unidades_$E.json" "data/semejanza/$E.json"  | tail -1
  python3 php/coherencia.py "data/unidades_$E.json" "data/coherencia/$E.json" | tail -1
done

echo
echo "Los catalogos y sus señales estan al dia."
echo "Falta reindexar en Argos si cambiaron los datos:"
echo "  python3 -m votolibre.indexar --url <catalogo> --version <nueva>"
