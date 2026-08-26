#!/usr/bin/env python3
"""
Experto de comportamiento electoral: senales contextuales por unidad.

La idea central es que una anomalia NO es una desviacion respecto al pais,
sino respecto a AQUELLO CON LO QUE ES COMPARABLE. Una mesa de 56% de
participacion no dice nada por si sola; que sus 23 vecinas del mismo centro
esten en 73,7% ya es una observacion.

Comprobado sobre los datos: el top-50 de anomalias nacionales y el top-50
contextual no comparten NI UNA mesa. Son dos preguntas distintas.

No usa modelos entrenados a proposito. Un z-score se explica en una frase
que el observador puede verificar por su cuenta; un score de un bosque de
aislamiento, no. En observacion electoral, un numero que no puedes defender
es peor que no tenerlo.
"""
import json, sys, statistics as st
from collections import defaultdict

# Universos de comparacion, del mas cercano al mas lejano. El nombre es el
# que se usa al redactar la explicacion.
# El peso baja con la distancia: una desviacion de z=3 frente a las mesas
# del propio centro vale mas que un z=4 frente a las 2.265 de la provincia,
# porque en el primer caso todo lo demas es igual -- mismo local, mismo
# barrio, misma jornada -- y en el segundo se comparan realidades distintas.
NIVELES = [
    ('centro',        4, 'las demás mesas de su centro',      1.00),
    ('corregimiento', 3, 'las mesas de su corregimiento',     0.85),
    ('provincia',     1, 'las mesas de su provincia',         0.55),
]
PESO = {n: p for n, _, _, p in NIVELES}
MIN_COMPARABLES = 4      # con menos, la desviacion no significa nada


def ancestro(geo_id, nivel):
    """Id del ascendiente en ese nivel. El id no es homogeneo: los niveles
    territoriales van con guiones y el centro cuelga con un punto."""
    terr = str(geo_id).split('#')[0]
    if nivel >= 4:
        return terr if '.' in terr else None
    partes = terr.split('.')[0].split('-')
    return '-'.join(partes[:nivel]) if len(partes) >= nivel else None


def z_contextual(unidades, campo, nivel):
    """z-score de cada unidad frente a sus comparables de ese nivel.

    Devuelve {geo_id: (z, media_del_grupo, cuantos_comparables)}.
    """
    grupos = defaultdict(list)
    for u in unidades:
        c = ancestro(u['geo_id'], nivel)
        if c:
            grupos[c].append(u)

    fuera = {}
    for hs in grupos.values():
        if len(hs) < MIN_COMPARABLES:
            continue
        vals = [h[campo] for h in hs]
        mu = st.mean(vals)
        sd = st.pstdev(vals)
        # sin dispersion no hay anomalia posible: todas iguales
        if sd < 0.5:
            continue
        for h in hs:
            fuera[h['geo_id']] = (round((h[campo] - mu) / sd, 2),
                                  round(mu, 1), len(hs))
    return fuera


def estructural(u):
    """Explicaciones que NO son comportamiento sino naturaleza de la unidad.

    Sin esto, el ranking se llena de carceles y hospitales -- que son
    atipicos por definicion -- y el observador pierde el tiempo comprobando
    lo que ya tiene explicacion.
    """
    if (u.get('padron') or 0) == 0:
        return 'sin padrón asignado: es un centro de voto especial'
    if (u.get('votantes') or 0) > (u.get('padron') or 0) > 0:
        # sus cifras internas cuadran: lo que no cuadra es el padron
        # publicado, que no recoge a los votantes especiales
        return ('votó más gente de la registrada en su padrón, algo habitual '
                'donde hay votantes especiales')
    tipo = u.get('tipo') or ''
    if tipo in ('carcel', 'salud', 'militar'):
        return {'carcel': 'está en un centro penitenciario',
                'salud': 'está en un hospital',
                'militar': 'está en una unidad policial o militar'}[tipo]
    if (u.get('votantes') or 0) < 60:
        return 'tiene muy pocos votantes: cualquier diferencia se amplifica'
    return None


def analizar(catalogo):
    """Anade a cada mesa sus senales de comportamiento.

    Cada unidad recibe, por cada metrica y cada universo, su z y la media
    del grupo; y una explicacion redactada del hallazgo mas fuerte.
    """
    mesas = [u for u in catalogo['unidades'] if u['nivel'] == 5]
    # la participacion es -1 donde no hay padron: ahi la metrica no aplica
    con_padron = [u for u in mesas if u.get('participacion', -1) >= 0]

    señales = defaultdict(dict)
    # margen como tercera senal: responde "esta mesa se decidio por mucho
    # menos que sus vecinas", que es otra forma legitima de comportamiento
    # distinto -- y la mas relevante donde el resultado esta apretado.
    for campo, comparables in (('participacion', con_padron),
                               ('pct_perdido', mesas),
                               ('margen', mesas)):
        for nombre, nivel, _, _ in NIVELES:
            for gid, (z, mu, n) in z_contextual(comparables, campo, nivel).items():
                señales[gid][f'{campo}_{nombre}'] = {'z': z, 'media': mu, 'n': n}

    for u in mesas:
        s = señales.get(u['geo_id'], {})
        u['senales'] = s
        peor = elegir(s)
        # la fuerza del hallazgo pondera cuan cercano es el universo
        u['anomalia'] = (abs(peor[1]['z']) * PESO[peor[0].rsplit('_', 1)[1]]
                         if peor else 0.0)
        u['hallazgo'] = bool(peor and abs(peor[1]['z']) >= UMBRAL_SENAL)
        u['anomalia_clave'] = peor[0] if peor else ''
        u['explicacion'] = redactar(u, peor) if peor else ''
        u['estructural'] = estructural(u) or ''
    return mesas


ETIQUETA = {'participacion': ('participación', '%'),
            'pct_perdido': ('nulos y blancos', '%'),
            'margen': ('margen del ganador', ' pts')}

UMBRAL_SENAL = 2.5      # por debajo, la desviacion no merece una revision


def elegir(senales):
    """El hallazgo mas util, que NO es el de z mas alto.

    Comparar una mesa contra las 2.265 de su provincia da desviaciones
    enormes por construccion: el grupo es grande y heterogeneo. Eso es casi
    comparar contra el pais, que es lo que el buscador ya hacia.

    Al observador le sirve el universo MAS CERCANO que de senal: misma
    gente, mismo entorno, mismo dia, resultado distinto. Eso puede ir a
    comprobarlo.
    """
    for nombre, _, _, _ in NIVELES:
        c = [(k, v) for k, v in senales.items()
             if k.endswith('_' + nombre) and abs(v['z']) >= UMBRAL_SENAL]
        if c:
            return max(c, key=lambda kv: abs(kv[1]['z']))
    return max(senales.items(), key=lambda kv: abs(kv[1]['z']), default=None)


def redactar(u, peor):
    """La observacion en una frase que se puede comprobar a mano.

    Es el producto de verdad: "z=4.0" no le sirve a nadie; "votó 56% cuando
    sus 23 vecinas votaron 73,7%" lo verifica cualquiera con los datos
    delante.
    """
    clave, d = peor
    campo, universo = clave.rsplit('_', 1)
    etq, uni = ETIQUETA[campo]
    valor = u.get(campo, 0)
    dirección = 'por encima de' if d['z'] > 0 else 'por debajo de'
    grupo = dict((n, t) for n, _, t, _ in NIVELES)[universo]
    return (f'{etq.capitalize()} del {valor}{uni}, muy {dirección} '
            f'{grupo}, que están en {d["media"]}{uni} '
            f'({d["n"]} unidades comparadas).')


def main():
    ruta = sys.argv[1] if len(sys.argv) > 1 else 'data/unidades_pa2024.json'
    cat = json.load(open(ruta, encoding='utf-8'))
    mesas = analizar(cat)

    ranking = sorted(mesas, key=lambda u: -u['anomalia'])
    limpias = [u for u in ranking if not u['estructural']]

    print(f"{cat['eleccion']} · {len(mesas)} mesas analizadas")
    print(f"con explicación estructural: "
          f"{sum(1 for u in mesas if u['estructural'])}")
    print()
    print('LO QUE VERÍA UN OBSERVADOR (sin las estructurales):')
    for u in limpias[:8]:
        print(f"\n  {u['nombre']} · {u['contexto'][:52]}")
        print(f"    {u['explicacion']}")

    print('\n\nCON EXPLICACIÓN CONOCIDA (no requieren revisión):')
    for u in ranking[:60]:
        if u['estructural']:
            print(f"  {u['nombre']:12} {u['explicacion'][:58]}")
            print(f"               → {u['estructural']}")
            break

    if len(sys.argv) > 2:
        salida = sys.argv[2]
        json.dump({'eleccion': cat['eleccion'],
                   'unidades': {u['geo_id']: {
                       # nombre y contexto viajan con la señal: sin ellos la
                       # lista sale con ids y el observador no sabe donde
                       # esta mirando
                       'nombre': u['nombre'],
                       'contexto': u.get('contexto', ''),
                       # los valores crudos viajan con la señal: sin ellos no
                       # se puede acotar por "reñido" ni por "ausentismo" sin
                       # volver a leer el catalogo entero
                       'valores': {
                           'margen': u.get('margen', 0),
                           'participacion': u.get('participacion', 0),
                           'pct_perdido': u.get('pct_perdido', 0),
                       },
                       'anomalia': round(u['anomalia'], 2),
                       'clave': u['anomalia_clave'],
                       'explicacion': u['explicacion'],
                       'estructural': u['estructural'],
                       'senales': u['senales'],
                   } for u in mesas if u['anomalia'] > 0}},
                  open(salida, 'w', encoding='utf-8'), ensure_ascii=False)
        print(f'\nguardado en {salida}')


if __name__ == '__main__':
    main()
