#!/usr/bin/env python3
"""Verifica las respuestas COMPROBANDO LAS FILAS, no las pistas.

Que el extractor diga "ganador == Mulino" no prueba que se aplicara. Aqui se
revisa el resultado devuelto: que todas las filas cumplan el filtro, que el
nivel sea el pedido, que el orden sea monotono en el campo declarado. Asi un
fallo no puede disfrazarse de acierto.
"""
import json, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor

URL = 'https://votolibre.info/panama/api/buscar.php'
OPS = {'>': lambda a, b: a > b, '<': lambda a, b: a < b,
       '>=': lambda a, b: a >= b, '==': lambda a, b: a == b,
       '!=': lambda a, b: a != b}


def preguntar(q, limite=8):
    d = json.dumps({'q': q, 'limite': limite}).encode()
    r = urllib.request.Request(URL, data=d, headers={
        'Content-Type': 'application/json', 'User-Agent': 'vl-verif/1.0'})
    with urllib.request.urlopen(r, timeout=60) as resp:
        return json.loads(resp.read())


def revisar(item, d):
    """Problemas encontrados en las FILAS devueltas."""
    fallos = []
    rs = d.get('resultados') or []
    p = d.get('pistas') or {}
    esp = item.get('esp') or {}

    # Preguntar es una respuesta valida cuando la consulta admite dos
    # lecturas: exigir resultados ahi premiaria al sistema por elegir una en
    # silencio.
    if d.get('modo') in ('ambigua', 'candidato_ausente'):
        if esp.get('ambigua_ok'):
            return fallos
        fallos.append(f'pregunta en vez de responder ({d.get("modo")})')
        return fallos

    if item['fam'] == 'fuera':
        if d.get('modo') != 'no_entendido':
            fallos.append(f'deberia decir que no lo sabe, y dijo {d.get("modo")}')
        return fallos

    if not rs:
        # vacio_ok: comprobado contra los datos que la respuesta correcta ES
        # ninguna. Sin esta marca, exigir resultados premia al sistema por
        # inventarse filas que no cumplen lo que se pidio.
        if item['fam'] != 'anomalia' and not esp.get('vacio_ok'):
            fallos.append('sin resultados')
        return fallos

    # nivel: todas las filas del nivel pedido
    if 'nivel' in esp:
        malos = {r['nivel'] for r in rs} - {esp['nivel']}
        if malos:
            fallos.append(f'niveles {sorted(malos)} colados, se pedia {esp["nivel"]}')

    # Condiciones. Las unidas por "o" forman un grupo: cada fila debe cumplir
    # AL MENOS UNA, no todas. Comprobarlas por separado daba por incumplida
    # "gano Lombana" en una consulta que pedia Mulino O Lombana.
    grupos = []
    for c in (p.get('condiciones') or []):
        if c.get('union') and grupos:
            grupos[-1].append(c)
        else:
            grupos.append([c])

    def cumple(r, c):
        if c['tipo'] == 'ganador':
            return OPS[c['op']](r['ganador'], c['valor'])
        campo = c['campo']
        if campo.startswith(('votos_g', 'puesto_g', 'ultimo_g')):
            return True                       # no viaja en la respuesta
        return campo not in r or OPS[c['op']](r[campo], c['valor'])

    for g in grupos:
        malas = [r for r in rs if not any(cumple(r, c) for c in g)]
        if malas:
            etq = ' o '.join(c['texto'] for c in g)
            fallos.append(f'{etq} incumplido en {len(malas)} filas')

    # tipo de local y circuito
    if p.get('tipo'):
        malas = [r for r in rs if r.get('tipo') and r['tipo'] != p['tipo']]
        if malas:
            fallos.append(f'tipo {p["tipo"]} incumplido en {len(malas)}')
    if p.get('circuito'):
        malas = [r for r in rs if r.get('circuito') != p['circuito']]
        if malas:
            fallos.append(f'circuito {p["circuito"]} incumplido en {len(malas)}')

    # ambito: cada fila debe colgar de esa unidad
    if p.get('ambito'):
        raiz = p['ambito']['geo_id']
        malas = [r for r in rs if not (r['geo_id'] == raiz
                 or r['geo_id'].startswith(raiz + '-')
                 or r['geo_id'].startswith(raiz + '.'))]
        if malas:
            fallos.append(f'fuera de {p["ambito"]["nombre"]}: {len(malas)} filas')

    # orden monotono en el campo declarado
    orden = d.get('orden')
    if orden and rs and orden[0] in rs[0]:
        campo, sentido = orden
        v = [r[campo] for r in rs if r.get(campo) is not None]
        ok = all(a >= b for a, b in zip(v, v[1:])) if sentido == 'desc' \
            else all(a <= b for a, b in zip(v, v[1:]))
        if not ok:
            fallos.append(f'orden por {campo} {sentido} no se cumple')
    return fallos


def una(item):
    try:
        d = preguntar(item['q'])
    except Exception as e:
        return item, None, [f'error de red: {e}']
    return item, d, revisar(item, d)


def main():
    base = __file__.rsplit('/', 1)[0]
    ruta = sys.argv[1] if len(sys.argv) > 1 else 'preguntas.json'
    banco = json.load(open(f'{base}/{ruta}', encoding='utf-8'))['preguntas']
    ok, problemas = 0, []
    with ThreadPoolExecutor(5) as ex:
        for item, d, fallos in ex.map(una, banco):
            if fallos:
                problemas.append((item, d, fallos))
            else:
                ok += 1
    print(f'\n{ok}/{len(banco)} verificadas sobre las filas devueltas')
    if problemas:
        print('\nA REVISAR')
        for item, d, fallos in problemas:
            n = len((d or {}).get('resultados') or [])
            print(f'\n  {item["q"][:62]}')
            print(f'     [{item["fam"]}] {n} filas · {"; ".join(fallos)[:92]}')
            for r in ((d or {}).get('resultados') or [])[:2]:
                print(f'       n{r["nivel"]} {r["nombre"][:28]:30} {r["ganador"]:9}'
                      f' part {r["participacion"]}%')


if __name__ == '__main__':
    main()
