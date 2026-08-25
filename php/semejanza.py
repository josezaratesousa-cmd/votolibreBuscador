#!/usr/bin/env python3
"""
Actas con el mismo resultado: al voto o en proporcion.

Son dos preguntas distintas y las dos tienen respuesta.

AL VOTO no hay ninguna: con cientos de votos repartidos entre nueve
candidaturas, que dos mesas coincidan exactamente seria mas raro que
cualquier anomalia de las que si aparecen. Cero es la respuesta.

EN PROPORCION depende de cuanto se redondee, y eso hay que decirlo: a una
decima tampoco hay ninguna; al punto entero salen cinco parejas. No es que
"haya" o "no haya", es que la semejanza necesita una tolerancia declarada.
"""
import json, sys
from collections import defaultdict

MIN_VALIDOS = 50      # con menos, coincidir en porcentaje no dice nada


def buscar(catalogo, decimales=0):
    mesas = [u for u in catalogo['unidades']
             if u['nivel'] == 5 and (u['validos'] or 0) >= MIN_VALIDOS]
    por = defaultdict(list)
    for u in mesas:
        v = u['validos']
        clave = tuple(round(100 * x / v, decimales) for x in u['vec'])
        por[clave].append(u)

    grupos = []
    for clave, us in por.items():
        if len(us) < 2:
            continue
        grupos.append({
            'reparto': list(clave),
            'n': len(us),
            'unidades': [{'geo_id': u['geo_id'], 'nombre': u['nombre'],
                          'contexto': u.get('contexto', ''),
                          'validos': u['validos'],
                          'vec': u['vec']} for u in us],
        })
    grupos.sort(key=lambda g: -g['n'])
    return {'comparadas': len(mesas), 'decimales': decimales, 'grupos': grupos}


def main():
    ruta = sys.argv[1] if len(sys.argv) > 1 else 'data/unidades_pa2024.json'
    cat = json.load(open(ruta, encoding='utf-8'))
    fuera = {'eleccion': cat['eleccion'], 'niveles': {}}

    for dec in (0, 1):
        r = buscar(cat, dec)
        fuera['niveles'][str(dec)] = r
        print('%s · redondeo a %d decimales: %d grupos, %d mesas' % (
            cat['eleccion'], dec, len(r['grupos']),
            sum(g['n'] for g in r['grupos'])))

    # exacto al voto, sin porcentajes
    por = defaultdict(list)
    for u in cat['unidades']:
        if u['nivel'] == 5 and (u['validos'] or 0) > 0:
            por[tuple(u['vec'])].append(u)
    exactos = [v for v in por.values() if len(v) > 1]
    fuera['exactos'] = len(exactos)
    print('exactos al voto: %d' % len(exactos))

    if len(sys.argv) > 2:
        json.dump(fuera, open(sys.argv[2], 'w', encoding='utf-8'),
                  ensure_ascii=False)
        print('guardado en', sys.argv[2])


if __name__ == '__main__':
    main()
