#!/bin/bash
# Sella index.html con la fecha de la publicación mas reciente.
#
# Sirve para saber de un vistazo si lo que se esta viendo es lo ultimo. Las
# cabeceras ya impiden cachear, pero cuando algo no cuadra la primera duda
# siempre es "¿estare viendo la version vieja?" -- y responderla mirando la
# pantalla ahorra el rodeo.
cd "$(dirname "$0")/.."
V=$(date -r "$(ls -t js/*.js js/*/*.js css/*.css | head -1)" +%Y%m%d.%H%M)
sed -i "s/<span id=\"ver\">[^<]*<\/span>/<span id=\"ver\">$V<\/span>/" index.html
grep -o '<span id="ver">[^<]*</span>' index.html
