#!/bin/bash
# Comprueba los modulos como MODULOS, no como scripts.
#
# `node --check` los analiza en modo script y se le escapan errores que solo
# existen en un modulo: un `const` repetido en el mismo ambito paso la
# comprobacion y tumbo el buscador entero en el navegador.
#
# Se importa cada archivo de verdad, con las dependencias sin resolver: si
# hay error de sintaxis salta antes de intentar cargarlas.
cd "$(dirname "$0")/.."
fallos=0
for f in js/*.js js/nucleo/*.js js/vistas/*.js; do
  salida=$(node --input-type=module -e "await import('file://$PWD/$f')" 2>&1 \
           | grep -m1 -E "SyntaxError.*(declared|Unexpected|Invalid)")
  if [ -n "$salida" ]; then
    printf "  FALLA  %-30s %s\n" "$f" "${salida:0:74}"
    fallos=$((fallos+1))
  fi
done
[ $fallos -eq 0 ] && echo "  los $(ls js/*.js js/nucleo/*.js js/vistas/*.js | wc -l) modulos analizan bien" \
                  || echo "  $fallos con errores de sintaxis"
exit $fallos
