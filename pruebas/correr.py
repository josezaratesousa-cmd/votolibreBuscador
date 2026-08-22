#!/usr/bin/env python3
"""Corre el banco de preguntas contra el buscador y compara con lo esperado.

  python3 pruebas/correr.py            resumen por familia
  python3 pruebas/correr.py --detalle  una linea por pregunta

Compara cuatro extracciones: nivel, ganador, campo del umbral y ambito.
Solo se evalua lo que la pregunta declara en `esp`; el resto se ignora.
"""
import json, sys, time, urllib.request, collections

URL = 'https://votolibre.info/panama/api/buscar.php'
BANCO = __file__.rsplit('/', 1)[0] + '/preguntas.json'


def preguntar(q):
    d = json.dumps({'q': q, 'limite': 5}).encode()
    r = urllib.request.Request(URL, data=d, headers={
        'Content-Type': 'application/json', 'User-Agent': 'votolibre-pruebas/1.0'})
    with urllib.request.urlopen(r, timeout=40) as resp:
        return json.loads(resp.read())


def revisar(esp, res):
    """Devuelve (aciertos, total, fallos[])"""
    p = res.get('pistas') or {}
    u = p.get('umbral') or {}
    a = p.get('ambito') or {}
    real = {
        'nivel':   (p.get('niveles') or [None])[0],
        'ganador': p.get('ganador'),
        'campo':   u.get('campo'),
        'ambito':  a.get('nombre'),
    }
    ok, tot, fallos = 0, 0, []
    for k, v in esp.items():
        tot += 1
        if real.get(k) == v:
            ok += 1
        else:
            fallos.append(f'{k}: esperaba {v!r}, dio {real.get(k)!r}')
    return ok, tot, fallos, real


def main():
    detalle = '--detalle' in sys.argv
    banco = json.load(open(BANCO, encoding='utf-8'))['preguntas']
    porfam = collections.defaultdict(lambda: {'ok': 0, 'tot': 0, 'n': 0,
                                              'sinres': 0, 'ms': 0, 'fallos': []})
    t0 = time.time()

    for i, item in enumerate(banco, 1):
        try:
            res = preguntar(item['q'])
        except Exception as e:
            print(f'{i:3} ERROR {item["q"][:50]}: {e}')
            continue
        ok, tot, fallos, real = revisar(item.get('esp') or {}, res)
        f = porfam[item['fam']]
        f['ok'] += ok; f['tot'] += tot; f['n'] += 1
        f['ms'] += res.get('ms', 0)
        nres = len(res.get('resultados') or [])
        if nres == 0 and item['fam'] not in ('fuera', 'anomalia'):
            f['sinres'] += 1
        if fallos:
            f['fallos'].append((item['q'], fallos))
        if detalle:
            marca = 'ok ' if not fallos else 'MAL'
            print(f'{i:3} {marca} [{item["fam"]:12}] {item["q"][:46]:48} '
                  f'{nres:2} res · {res["intencion"]["titulo"][:20]:22} '
                  f'{("; ".join(fallos))[:60]}')

    print('\n' + '=' * 74)
    print(f'{"FAMILIA":14} {"PREG":>5} {"EXTRACCION":>12} {"SIN RES":>8} {"ms":>6}')
    print('-' * 74)
    tok = ttot = 0
    for fam, f in porfam.items():
        pct = 100 * f['ok'] / f['tot'] if f['tot'] else 100
        tok += f['ok']; ttot += f['tot']
        print(f'{fam:14} {f["n"]:5} {f["ok"]:4}/{f["tot"]:<4} {pct:3.0f}% '
              f'{f["sinres"]:6}  {f["ms"]//max(1,f["n"]):5}')
    print('-' * 74)
    print(f'{"TOTAL":14} {len(banco):5} {tok:4}/{ttot:<4} '
          f'{100*tok/max(1,ttot):3.0f}%          {time.time()-t0:5.0f}s')

    print('\nFALLOS DE EXTRACCION')
    for fam, f in porfam.items():
        for q, fl in f['fallos']:
            print(f'  [{fam:12}] {q[:52]:54} {"; ".join(fl)[:70]}')


if __name__ == '__main__':
    main()
