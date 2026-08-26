#!/usr/bin/env python3
"""
Coherencia interna de cada acta: si sus propias cifras cuadran entre si.

Es distinto de una anomalia de comportamiento y hay que separarlo. Una mesa
con 141% de participacion parece un hallazgo electoral, pero si ademas sus
votos por candidatura suman 8 mientras dice 510 emitidos, lo que hay es un
DATO ROTO en la fuente -- no gente votando dos veces.

Presentar las dos cosas igual es el peor error posible aqui: se enseña como
irregularidad algo que solo demuestra que alguien tecleo mal una celda.

Reglas que debe cumplir un acta:
  votos por candidatura  ==  validos
  validos + blancos + nulos  ==  emitidos
  emitidos  <=  electores        (salvo centros sin padron asignado)
"""
import json, sys
from collections import Counter

# margen de un voto para redondeos del propio TE
TOLERANCIA = 1


def revisar(u):
    """Incoherencias de un acta. Lista vacia = cuadra."""
    fallos = []
    vec = u.get('vec') or []
    suma_vec = sum(vec)
    val = u.get('validos') or 0
    em = u.get('emitidos', u.get('votantes')) or 0
    el = u.get('padron') or 0
    bl = u.get('blancos') or 0
    nl = u.get('nulos') or 0

    if abs(suma_vec - val) > TOLERANCIA:
        fallos.append({
            'tipo': 'vec_vs_validos',
            'texto': f'los votos por candidatura suman {suma_vec} '
                     f'pero el acta declara {val} válidos',
            'brecha': val - suma_vec})

    if abs((val + bl + nl) - em) > TOLERANCIA:
        fallos.append({
            'tipo': 'suma_vs_emitidos',
            'texto': f'válidos + blancos + nulos son {val + bl + nl} '
                     f'y los emitidos {em}',
            'brecha': em - (val + bl + nl)})

    if el > 0 and em > el:
        fallos.append({
            'tipo': 'emitidos_vs_padron',
            'texto': f'{em} votantes sobre un padrón de {el}',
            'brecha': em - el})
    return fallos


def main():
    ruta = sys.argv[1] if len(sys.argv) > 1 else 'data/unidades_pa2024.json'
    cat = json.load(open(ruta, encoding='utf-8'))
    mesas = [u for u in cat['unidades'] if u['nivel'] == 5]

    rotas, cuenta = {}, Counter()
    for u in mesas:
        f = revisar(u)
        if not f:
            continue
        for x in f:
            cuenta[x['tipo']] += 1
        rotas[u['geo_id']] = {
            'nombre': u['nombre'],
            'contexto': u.get('contexto', ''),
            'fallos': f,
            'cifras': {'padron': u.get('padron'), 'votantes': u.get('votantes'),
                       'validos': u.get('validos'), 'blancos': u.get('blancos'),
                       'nulos': u.get('nulos'), 'suma_vec': sum(u.get('vec') or [])},
        }

    print('%s · %d mesas · %d con incoherencias' % (
        cat['eleccion'], len(mesas), len(rotas)))
    for t, n in cuenta.most_common():
        print('   %-22s %d' % (t, n))

    # las que mas importan: las que ya enseñabamos como anomalia
    mas = [g for g, r in rotas.items()
           if any(x['tipo'] == 'emitidos_vs_padron' for x in r['fallos'])]
    dobles = [g for g in mas
              if any(x['tipo'] != 'emitidos_vs_padron' for x in rotas[g]['fallos'])]
    print()
    print('mesas con mas votos que votantes: %d' % len(mas))
    print('  de esas, con ADEMAS otra incoherencia: %d' % len(dobles))
    print('  (esas no son comportamiento: son datos rotos en la fuente)')
    for g in dobles[:4]:
        r = rotas[g]
        print('    %-11s %s' % (r['nombre'], r['fallos'][0]['texto'][:62]))

    if len(sys.argv) > 2:
        json.dump({'eleccion': cat['eleccion'], 'unidades': rotas},
                  open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)
        print('\nguardado en', sys.argv[2])


if __name__ == '__main__':
    main()
