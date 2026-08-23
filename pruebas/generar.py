#!/usr/bin/env python3
"""Genera ~1000 preguntas combinando las formas reales de preguntar.

No es una lista escrita a mano: se cruzan plantillas, verbos, niveles,
ambitos, candidatos y umbrales. Asi salen variantes que a mano se olvidan
-- imperativos, coloquialismos, sinonimos de nivel, orden invertido.

Cada pregunta lleva `esp`: lo que el extractor DEBERIA sacar. Solo se
evalua lo que se declara.
"""
import json, itertools, random, sys

random.seed(7)   # reproducible: el mismo banco en cada ejecucion

# ── vocabulario humano ────────────────────────────────────────────────
ARRANQUES = [
    '', 'dame ', 'muestrame ', 'listame ', 'quiero ver ', 'necesito ',
    'buscame ', 'en que ', 'cuales son ', 'hay ', 'existen ',
]
NIVELES = {
    1: ['provincias', 'comarcas'],
    2: ['distritos', 'municipios'],
    3: ['corregimientos'],
    4: ['centros', 'centros de votacion', 'colegios', 'escuelas', 'locales', 'actas'],
}
GANAR = ['gana', 'gano', 'ha ganado', 'haya ganado', 'quedo primero',
         'salio primero', 'fue el mas votado', 'se impuso', 'lidera', 'arraso']
OBTENER = ['obtuvo', 'saco', 'logro', 'consiguio', 'alcanzo', 'tiene', 'sumo']
MAS = ['mas de', 'mas del', 'por encima de', 'supera los', 'paso de',
       'al menos', 'arriba de']
MENOS = ['menos de', 'menos del', 'por debajo de', 'no llega a', 'hasta',
         'como mucho', 'bajo']
CANDIDATOS = ['Mulino', 'Lombana', 'Torrijos', 'Roux', 'Carrizo', 'Zulay']
AMBITOS = [
    ('Herrera', 1), ('Colon', 1), ('Chiriqui', 1), ('Veraguas', 1),
    ('Los Santos', 1), ('Darien', 1), ('Panama Oeste', 1), ('Ngabe Bugle', 1),
    ('Kuna Yala', 1), ('Bocas del Toro', 1),
    ('Chitre', 2), ('David', 2), ('Arraijan', 2), ('San Miguelito', 2),
    ('La Chorrera', 2), ('Santiago', 2), ('Penonome', 2), ('Bugaba', 2),
    ('Tocumen', 3), ('Juan Diaz', 3),
]
POSICIONES = [('segundo', 2), ('tercero', 3), ('cuarto', 4), ('ultimo', 'ultimo')]

CAMPOS_PCT = [
    (['participacion', 'la participacion'], 'participacion', [50, 60, 70, 75, 90, 95]),
    (['nulos', 'votos nulos', 'votos perdidos'], 'pct_perdido', [3, 5, 8, 10, 15]),
    (['margen', 'de diferencia', 'de margen'], 'margen', [1, 2, 5, 10, 20]),
]
CAMPOS_NUM = [
    (['votantes', 'electores'], 'votantes', [100, 500, 1000, 3000, 5000, 10000]),
    (['de padron', 'inscritos'], 'padron', [500, 2000, 8000, 20000]),
]

P = []
def add(q, **esp):
    P.append({'q': ' '.join(q.split()), 'fam': esp.pop('fam'), 'esp': esp})

# ── 1. ganador por nivel ──────────────────────────────────────────────
for niv, nombres in NIVELES.items():
    for nom in nombres:
        for v in GANAR:
            for c in random.sample(CANDIDATOS, 2):
                add(f'{random.choice(ARRANQUES)}{nom} donde {v} {c}',
                    fam='ganador', nivel=niv, ganador=c)

# ── 2. ambito: quien gano en X ────────────────────────────────────────
for amb, _ in AMBITOS:
    for v in random.sample(GANAR, 3):
        add(f'quien {v} en {amb}', fam='ambito', ambito=amb.lower())
    for nom in ['centros', 'corregimientos', 'distritos']:
        add(f'{nom} de {amb}', fam='ambito', ambito=amb.lower())

# ── 3. umbrales en porcentaje ─────────────────────────────────────────
for etiquetas, campo, valores in CAMPOS_PCT:
    for et in etiquetas:
        for cmp_, op in [(MAS, '>'), (MENOS, '<')]:
            for c in random.sample(cmp_, 3):
                v = random.choice(valores)
                niv = random.choice([1, 2, 3, 4])
                nom = random.choice(NIVELES[niv])
                add(f'{nom} con {et} {c} {v}%', fam='umbral_pct',
                    nivel=niv, campo=campo)

# ── 4. umbrales numericos ─────────────────────────────────────────────
for etiquetas, campo, valores in CAMPOS_NUM:
    for et in etiquetas:
        for cmp_, op in [(MAS, '>'), (MENOS, '<')]:
            for c in random.sample(cmp_, 3):
                v = random.choice(valores)
                niv = random.choice([2, 3, 4])
                nom = random.choice(NIVELES[niv])
                add(f'{nom} con {c} {v} {et}', fam='umbral_num',
                    nivel=niv, campo=campo)

# ── 5. votos de un candidato ──────────────────────────────────────────
for c in CANDIDATOS:
    for v in OBTENER:
        for cmp_, op in [(MAS, '>'), (MENOS, '<')]:
            niv = random.choice([1, 2, 3, 4])
            nom = random.choice(NIVELES[niv])
            n = random.choice([100, 500, 1000, 5000, 20000])
            add(f'{nom} donde {c} {v} {random.choice(cmp_)} {n} votos',
                fam='votos_cand', nivel=niv)

# ── 6. posiciones ─────────────────────────────────────────────────────
for c in CANDIDATOS:
    for pos, _ in POSICIONES:
        for verbo in ['queda', 'quedo', 'termino', 'esta']:
            niv = random.choice([2, 3, 4])
            nom = random.choice(NIVELES[niv])
            add(f'{nom} donde {c} {verbo} {pos}', fam='posicion', nivel=niv)

# ── 7. combinadas: ambito + nivel + candidato/umbral ──────────────────
for amb, _ in AMBITOS:
    c = random.choice(CANDIDATOS)
    niv = random.choice([3, 4])
    nom = random.choice(NIVELES[niv])
    add(f'{nom} de {amb} donde gano {c}', fam='combinada',
        nivel=niv, ambito=amb.lower(), ganador=c)
    et, campo, vals = random.choice(CAMPOS_PCT)
    add(f'{nom} de {amb} con {et[0]} mas de {random.choice(vals)}%',
        fam='combinada', nivel=niv, ambito=amb.lower(), campo=campo)

# ── 8. dos condiciones unidas por conector ────────────────────────────
for c1, c2 in itertools.islice(itertools.permutations(CANDIDATOS, 2), 20):
    niv = random.choice([3, 4])
    nom = random.choice(NIVELES[niv])
    add(f'{nom} donde gano {c1} y {c2} quedo segundo', fam='dos_cond', nivel=niv)
    add(f'{nom} donde {c1} saco mas de 500 votos y {c2} menos de 100',
        fam='dos_cond', nivel=niv)

# ── 9. coloquial y elipsis ────────────────────────────────────────────
COLOQUIAL = [
    ('donde le fue mejor a {c}', {'fam': 'coloquial'}),
    ('donde le fue peor a {c}', {'fam': 'coloquial'}),
    ('donde arraso {c}', {'fam': 'coloquial'}),
    ('donde la gente no salio a votar', {'fam': 'coloquial'}),
    ('donde hubo mas gente votando', {'fam': 'coloquial'}),
    ('donde se votaron mas papeletas malas', {'fam': 'coloquial'}),
    ('sitios con poca gente en las urnas', {'fam': 'coloquial'}),
    ('lugares donde casi nadie voto', {'fam': 'coloquial'}),
    ('donde estuvo peleado el resultado', {'fam': 'coloquial'}),
    ('donde no hubo competencia', {'fam': 'coloquial'}),
    ('los sitios mas grandes para votar', {'fam': 'coloquial'}),
    ('donde voto mas gente que nunca', {'fam': 'coloquial'}),
]
for plantilla, meta in COLOQUIAL:
    for c in random.sample(CANDIDATOS, 3):
        add(plantilla.format(c=c), **meta)

# ── 10. erratas ───────────────────────────────────────────────────────
ERRATAS = ['provicias', 'distrtios', 'coregimientos', 'centos', 'coelgios',
           'partcipacion', 'corregimietos', 'provinicas']
for e in ERRATAS:
    for v in random.sample(GANAR, 2):
        c = random.choice(CANDIDATOS)
        add(f'{e} donde {v} {c}', fam='errata', ganador=c)

# ── 11. fuera de alcance ──────────────────────────────────────────────
FUERA = [
    'cuanto costo la campana', 'quien es el presidente actual',
    'cuando son las proximas elecciones', 'cuantos diputados tiene la asamblea',
    'que dice la constitucion sobre el voto', 'donde queda el tribunal electoral',
    'como me inscribo para votar', 'cual es el sueldo del presidente',
]
for f in FUERA:
    add(f, fam='fuera')

# ── 12. interrogativos y orden invertido ──────────────────────────────
for niv, nombres in NIVELES.items():
    for nom in nombres[:2]:
        for c in random.sample(CANDIDATOS, 3):
            add(f'en que {nom} gano {c}', fam='interrogativo', nivel=niv, ganador=c)
            add(f'cuales son los {nom} que gano {c}', fam='interrogativo', nivel=niv, ganador=c)
            add(f'{c} en que {nom} gano', fam='invertido', nivel=niv, ganador=c)
            add(f'{nom} ganados por {c}', fam='invertido', nivel=niv, ganador=c)

# ── 13. ambito + posicion + umbral juntos ─────────────────────────────
for amb, _ in random.sample(AMBITOS, 12):
    c = random.choice(CANDIDATOS)
    pos, _v = random.choice(POSICIONES)
    add(f'centros de {amb} donde {c} queda {pos}', fam='ambito_pos',
        nivel=4, ambito=amb.lower())
    add(f'corregimientos de {amb} con participacion menor al 70%',
        fam='ambito_umbral', nivel=3, ambito=amb.lower(), campo='participacion')
    add(f'escuelas de {amb} donde {c} saco mas de 300 votos',
        fam='ambito_votos', nivel=4, ambito=amb.lower())

# ── 14. negaciones ────────────────────────────────────────────────────
for c in CANDIDATOS:
    for niv in (3, 4):
        nom = random.choice(NIVELES[niv])
        add(f'{nom} donde {c} no gano', fam='negacion', nivel=niv)
        add(f'{nom} donde {c} no saco ningun voto', fam='negacion', nivel=niv)
        add(f'{nom} donde {c} no fue el mas votado', fam='negacion', nivel=niv)

# ── 15. rangos y comparaciones sueltas ────────────────────────────────
for niv in (2, 3, 4):
    nom = random.choice(NIVELES[niv])
    add(f'{nom} con la mayor participacion', fam='superlativo', nivel=niv)
    add(f'{nom} con la menor participacion', fam='superlativo', nivel=niv)
    add(f'{nom} mas grandes', fam='superlativo', nivel=niv)
    add(f'{nom} mas pequenos', fam='superlativo', nivel=niv)
    add(f'{nom} con mas nulos', fam='superlativo', nivel=niv)
    add(f'{nom} mas renidos', fam='superlativo', nivel=niv)
    add(f'los 10 {nom} con mas votantes', fam='superlativo', nivel=niv)

vistos, unicas = set(), []
for p in P:
    if p['q'] not in vistos:
        vistos.add(p['q']); unicas.append(p)

salida = {'generado_por': 'generar.py', 'total': len(unicas), 'preguntas': unicas}
ruta = __file__.rsplit('/', 1)[0] + '/banco1000.json'
json.dump(salida, open(ruta, 'w', encoding='utf-8'), ensure_ascii=False)

import collections
c = collections.Counter(p['fam'] for p in unicas)
print(f'{len(unicas)} preguntas unicas')
for fam, n in c.most_common():
    print(f'  {fam:14} {n}')
