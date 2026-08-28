/* ============================================================
   Buscador semántico.

   Paleta sobre el mapa (Ctrl+K o el botón de la barra). Una sola llamada
   a api/buscar.php devuelve la intención y los resultados; la respuesta
   se pinta de tres formas según la confianza:

     ejecutado    → lista o ranking, ya ordenados
     preguntar    → dos opciones para que elija el usuario
     no_entendido → qué contienen los datos, con ejemplos

   El ranking NUNCA lo calcula el modelo: la intención elige la métrica y
   el orden lo hace el servidor sobre el campo real.
   ============================================================ */
import { estado, nodo, navegar, seleccionar, suscribir } from '../nucleo/estado.js';
import { cargarHijos } from '../nucleo/datos.js';
import { fmt, f1, esc, empatados, SESION, evento } from '../nucleo/util.js';
import * as C from '../nucleo/conjunto.js';
import * as G from '../nucleo/grafo_conjunto.js';

const NIVEL = ['', 'Provincia', 'Distrito', 'Corregimiento', 'Centro', 'Mesa'];
let velo, caja, entrada, cuerpo, botonIr, botonLimpiar, ultima = '', abierta = false;
let ultimos = [], ultimaRespuesta = null;

export function montar() {
  velo = document.createElement('div');
  velo.className = 'bs-velo';
  velo.innerHTML = `
    <div class="bs-caja" role="dialog" aria-label="Buscador">
      <div class="bs-entrada">
        <svg width="19" height="19" viewBox="0 0 16 16" fill="none"
             stroke="currentColor" stroke-width="1.6">
          <circle cx="7" cy="7" r="4.6"/><path d="M10.4 10.4 14 14" stroke-linecap="round"/></svg>
        <input id="bsInput" autocomplete="off" spellcheck="false"
               placeholder="Busca un centro o pregunta algo…">
        <button class="bs-limpiar" id="bsLimpiar" hidden
                aria-label="Borrar lo escrito" title="Borrar lo escrito">
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none"
               stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <path d="M2.6 13.4h10.8M9.4 2.9l3.7 3.7-5 5H5.3l-2-2z"/>
          </svg>
        </button>
        <button class="bs-ir" id="bsIr" title="Buscar (Enter)">Buscar</button>
        <button class="bs-info" id="bsInfo" aria-label="Qué se puede preguntar"
                title="Qué se puede preguntar">i</button>
        <!-- solo visible en telefono: alli el campo se oculta y sin esto
             no se sabria de que consulta son los resultados -->
        <span class="bs-lee" id="bsLee"></span>
        <button class="bs-cerrar" id="bsCerrar" aria-label="Cerrar" title="Cerrar (Esc)">✕</button>
      </div>
      <div class="bs-cuerpo" id="bsCuerpo"></div>
    </div>`;
  document.body.appendChild(velo);
  caja    = velo.querySelector('.bs-caja');
  entrada = velo.querySelector('#bsInput');
  cuerpo  = velo.querySelector('#bsCuerpo');
  botonIr = velo.querySelector('#bsIr');
  // En modo incrustado (dentro de un iframe en la pagina de ayuda) el
  // panel ocupa el iframe entero, sin nada detras que "cerrar" tenga
  // sentido de mostrar. La X avisa a la pagina padre para que sea ELLA
  // quien cierre el recuadro de prueba, en vez de vaciar este panel.
  velo.querySelector('#bsCerrar').onclick = document.body.classList.contains('incrustado')
    ? () => window.parent.postMessage({ tipo: 'vl-cerrar-prueba' }, location.origin)
    : cerrar;
  botonLimpiar = velo.querySelector('#bsLimpiar');
  botonLimpiar.onclick = () => { entrada.value = ''; entrada.focus(); reposo(); };

  velo.querySelector('#bsInfo').onclick = () => {
    // La ayuda paso de ser un panel interno a una pagina publica aparte
    // (ayuda.html): con la seccion de arquitectura, el texto a 14px en un
    // panel de 400px quedaba demasiado apretado para leer con comodidad.
    // Se abre en pestaña nueva para no perder la busqueda en curso.
    window.open('ayuda.html', '_blank');
    // quien abre la ayuda no supo que preguntar; si luego reformula, es que
    // le hizo falta -- y eso no se ve mirando solo las busquedas
    evento('info', ultima || null);
  };

  // El panel NO se cierra al pulsar fuera ni con Escape: solo con la ✕.
  // Perder una busqueda con doce resultados y su seleccion a medias por un
  // toque descuidado al margen es un accidente caro -- y en telefono, donde
  // el velo ocupa toda la pantalla, pasaba constantemente.
  velo.addEventListener('click', e => {
    if (e.target === velo) {
      // se acusa recibo del toque para que no parezca que no responde
      caja.classList.remove('avisa');
      void caja.offsetWidth;          // reinicia la animacion
      caja.classList.add('avisa');
      setTimeout(() => caja.classList.remove('avisa'), 400);
    }
  });
  // Se busca al pulsar Enter, no al teclear. Con debounce salian resultados
  // de consultas a medio escribir ("provincias donde gana Mu") y el usuario
  // veia respuestas que no habia pedido; ademas cada pausa costaba una
  // llamada a la GPU.
  entrada.addEventListener('keydown', e => {
    // Escape limpia el campo en vez de cerrar: es la tecla del arrepentido
    // al escribir, no la de tirar el trabajo hecho
    if (e.key === 'Escape') {
      if (entrada.value) { entrada.value = ''; entrada.focus(); }
      return;
    }
    if (e.key === 'Enter')  { consultar(entrada.value); }
  });
  // mientras se escribe solo se limpia lo anterior: dejar en pantalla el
  // resultado de la consulta previa mientras se teclea otra confunde
  entrada.addEventListener('input', () => {
    refrescarLimpiar();
    if (!entrada.value.trim()) { reposo(); return; }
    if (caja.classList.contains('escrito')) esperando();
  });
  botonIr.onclick = () => consultar(entrada.value);

  cuerpo.addEventListener('click', async e => {
    // ORDEN IMPORTANTE: el botón + vive DENTRO de la fila, y la fila lleva
    // data-ir. Si se comprobara data-ir primero, añadir se interpretaría
    // como "abrir esta unidad" y la paleta se cerraría sin añadir nada.
    const add = e.target.closest('[data-add]');
    if (add) {
      const u = ultimos.find(x => x.geo_id === add.dataset.add);
      if (u) {
        C.agregar(u, ultima);
        // se repinta para que el botón pase a modo quitar (✓ / ✕)
        if (ultimaRespuesta) pintar(ultimaRespuesta);
        // Se lleva la vista a la selección aunque `agregar` no sume nada: si
        // la unidad ya estaba, el usuario igual espera verla, y antes el
        // mapa y los KPIs se quedaban en la vista nacional.
        mostrarConjunto();
      }
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      C.quitar(del.dataset.del);
      pintar(ultimaRespuesta);      // el botón vuelve a ser un +
      return;
    }
    if (e.target.closest('[data-todas]')) {
      evento('agregado_todos', String(ultimos.length));
      C.agregar(ultimos, ultima);
      cerrar();
      mostrarConjunto();
      return;
    }
    if (e.target.closest('[data-reemplazar]')) {
      C.vaciar();
      C.agregar(ultimos, ultima);
      cerrar();
      mostrarConjunto();
      return;
    }
    if (e.target.closest('[data-vermas]')) { panelHistorial(); return; }
    const olv = e.target.closest('[data-olvidar]');
    if (olv) { olvidar(olv.dataset.olvidar); inicio(); return; }
    // Ver los resultados de ESA unidad, no del total: se abre su panel de
    // detalle y la fila no navega, que es lo que hace el resto de la fila.
    const ver = e.target.closest('[data-ver]');
    if (ver) {
      e.stopPropagation();
      evento('detalle');
      const id = ver.dataset.ver;
      // los centros y mesas de una busqueda no existen como nodo hasta que
      // alguien los crea -- pero verlas no debe agregarlas a la seleccion,
      // eso es lo que hace el "+". Antes se llamaba a C.agregar() solo para
      // que el nodo existiera, y como efecto secundario quedaba
      // seleccionada: "ver" (▤) sumaba a la seleccion igual que "+".
      if (!nodo(id)) {
        const u = (ultimos || []).find(x => x.geo_id === id);
        // "mesas raras" (modo comportamiento) no trae el reparto real de
        // votos -- el experto solo calcula la señal de anomalia, no el
        // detalle de cada candidatura. Un nodo sintetico con vec:[] (array
        // vacio) es "truthy" en JS: engañaba a G.sintetico(), que tomaba la
        // rama de "ya tengo vec real" y dejaba TANTO vec como metricas
        // vacios -- el peor caso, el detalle mostraba cero en todo. Se pide
        // el dato real del centro (que si trae el reparto de votos) y se
        // extrae la mesa exacta antes de abrir el detalle.
        if (u && u.nivel === 5 && (!u.vec || !u.vec.length) && id.includes('#')) {
          await verDetalleReal(id, u);
        } else if (u) {
          estado.nodos[id] = G.sintetico(u);
        }
      }
      seleccionar(id);
      // El buscador se queda abierto DEBAJO: al cerrar el detalle se vuelve
      // a la lista, que es de donde se venia. Cerrarlo aqui dejaria al
      // usuario en el mapa, sin sus resultados.
      return;
    }
    // volver de la ayuda a donde se estaba
    if (e.target.closest('[data-cerrar-ayuda]')) {
      cuerpo.innerHTML = ayudaVolver || '';
      if (!ayudaVolver) caja.classList.remove('escrito');
      ayudaVolver = null;
      return;
    }
    if (e.target.closest('[data-semej-pct]')) { pintarSemejanza(true); return; }
    // elegir una lectura equivale a repetir la pregunta con la accion fijada
    const nvl = e.target.closest('[data-nivel]');
    if (nvl) { elegirNivel(nvl); return; }
    const lectura = e.target.closest('[data-amb-op]');
    if (lectura) { elegirLectura(lectura); return; }
    // "si"/"no" al riesgo economico: repetir la MISMA pregunta con la
    // respuesta ya fijada, para que el backend siga al paso siguiente
    // (pais_o_provincia si aplica, o el resultado real).
    // El boton de aceptar riesgo se quito: el cruce economico bloquea
    // directo, sin nada que confirmar.
    const pop = e.target.closest('[data-pais-o-provincia]');
    if (pop) {
      // NO se fuerza el riesgo economico aqui: el backend pregunta pais o
      // provincia SIEMPRE que aplique, no solo dentro del flujo economico
      // ("como voto los presos" tambien pasa por aqui, y ahi no hay ningun
      // riesgo que aceptar). Forzar true asumia una respuesta que nunca se
      // pidio -- ese era el fallo que hacia reaparecer el aviso economico
      // como si fuera un resultado.
      consultar(ultima, undefined, undefined, undefined, undefined,
               undefined, undefined, pop.dataset.paisOProvincia);
      return;
    }
    const ic = e.target.closest('[data-ir-cargo]');
    if (ic) {
      irACargo(CARGO_DE[ic.dataset.irCargo]).then(() => consultar(ultima));
      return;
    }
    const ag = e.target.closest('[data-agrupar]');
    if (ag) {
      const k = ag.dataset.agrupar;
      consultar(ultima, null, filtroActual, null,
                String(agrupadoActual) === k ? '' : k);   // pulsar de nuevo lo quita
      return;
    }
    const mas = e.target.closest('[data-mas]');
    if (mas) { consultar(ultima, null, filtroActual, +mas.dataset.mas,
                         agrupadoActual); return; }
    const fl = e.target.closest('[data-filtro]');
    if (fl) { consultar(ultima, null, fl.dataset.filtro || null, null,
                        agrupadoActual); return; }
    const ej = e.target.closest('[data-ejemplo]');
    if (ej) {
      ayudaVolver = null;      // se va a otra consulta: ya no hay a donde volver
      evento('info_ejemplo', ej.dataset.ejemplo);
      entrada.value = ej.dataset.ejemplo;
      // Una consulta guardada pertenece al proceso en que se hizo: "distritos
      // donde ganó X" significa otra cosa en presidencial que en alcaldía.
      // Al relanzarla se cambia el selector antes de preguntar.
      irACargo(ej.dataset.cargo).then(() => consultar(entrada.value));
      return;
    }
    const op = e.target.closest('[data-accion]');
    if (op) { consultar(ultima, op.dataset.accion, null, null, ''); return; }
    const ir = e.target.closest('[data-ir]');
    if (ir) { cerrar(); navegar(ir.dataset.ir); return; }
  });

  addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); abrir(); }
  });
  const b = document.getElementById('btnBuscar');
  if (b) b.onclick = abrir;
}

export function abrir() {
  abierta = true;
  velo.classList.add('on');
  entrada.focus(); entrada.select();
  refrescarLimpiar();
  if (!entrada.value.trim()) { reposo(); return; }
  // Al reabrir, la lista seguía pintada tal cual se dejó: los botones
  // mostraban "+" en unidades que ya se habían añadido después. Se repinta
  // con la respuesta guardada para que reflejen la selección actual.
  if (ultimaRespuesta) pintar(ultimaRespuesta);
}

/**
 * Abre el panel y ejecuta una consulta de una vez, para casos como la
 * pagina de ayuda: un boton "probar" que carga index.html dentro de un
 * iframe con la pregunta ya puesta, y aqui se resuelve mostrando el
 * MISMO renderizador del buscador real -- nada de una segunda copia del
 * pintado en otra pagina.
 */
export function abrirCon(q) {
  entrada.value = q;
  abrir();
  consultar(q);
}

/** Al editar tras una busqueda: se retira el resultado viejo. */
/** El texto cambia por teclado, por historial o por un ejemplo: el botón
 *  de borrar se actualiza desde aquí para no depender del evento `input`,
 *  que no se dispara cuando el valor se asigna por código. */
/** Cambia el proceso electoral y espera a que el árbol esté cargado. */
function irACargo(cargo) {
  if (!cargo || cargo === estado.cargo) return Promise.resolve();
  return new Promise(res => {
    const off = suscribir(ev => { if (ev === 'cargo') { off(); res(); } });
    document.dispatchEvent(new CustomEvent('vl-cargo', { detail: cargo }));
    setTimeout(() => { off(); res(); }, 6000);
  });
}

function refrescarLimpiar() {
  if (botonLimpiar) botonLimpiar.hidden = !entrada.value;
}

function esperando() {
  cuerpo.innerHTML = `<div class="bs-cargando">Pulsa Enter para buscar</div>`;
}

/** Estado inicial: el cajón centrado, sin resultados. */
function reposo() {
  caja.classList.remove('escrito');
  refrescarLimpiar();
  cuerpo.innerHTML = '';
  inicio();
}
export function cerrar() { abierta = false; velo.classList.remove('on'); }

function aviso(txt) {
  const a = document.createElement('div');
  a.className = 'bs-aviso';
  a.textContent = txt;
  caja.appendChild(a);
  setTimeout(() => a.remove(), 2200);
}

/* ── panel lateral con el historial completo ─────────────────────
   En reposo las pastillas se recortan; aquí cabe la pregunta entera, con
   qué cargo se hizo y cuándo. Sirve para volver sobre lo que uno ya buscó
   sin tener que reescribirlo de memoria.
   ─────────────────────────────────────────────────────────────── */
const CARGO_ETIQUETA = {
  PRESIDENTE: 'Presidencial', ALCALDE: 'Alcaldía', REPRESENTANTE: 'Representante',
  DIPUTADO_UNI: 'Dip. uninominal', DIPUTADO_PLURI: 'Dip. plurinominal',
  CONSEJAL: 'Concejal',
};
let panelHist;

function panelHistorial() {
  if (!panelHist) {
    panelHist = document.createElement('aside');
    panelHist.className = 'hp';
    document.body.appendChild(panelHist);
    panelHist.addEventListener('click', e => {
      if (e.target.closest('[data-cerrar-hp]')) { panelHist.classList.remove('on'); return; }
      const olv = e.target.closest('[data-olvidar]');
      if (olv) { olvidar(olv.dataset.olvidar); pintarPanelHistorial(); inicio(); return; }
      const ir = e.target.closest('[data-ejemplo]');
      if (ir) {
        panelHist.classList.remove('on');
        entrada.value = ir.dataset.ejemplo;
        abrir();
        // igual que en las pastillas de reposo: la consulta pertenece al
        // proceso en que se hizo, asi que el selector cambia antes
        irACargo(ir.dataset.cargo).then(() => consultar(entrada.value));
      }
    });
  }
  pintarPanelHistorial();
  panelHist.classList.add('on');
}

function pintarPanelHistorial() {
  const h = historial();
  panelHist.innerHTML = `
    <div class="hp-cab">
      <div>
        <span class="eti">Historial</span>
        <b>${h.length} búsqueda${h.length === 1 ? '' : 's'}</b>
      </div>
      <button class="hp-x" data-cerrar-hp aria-label="Cerrar">✕</button>
    </div>
    <div class="hp-lista">
      ${h.length ? h.map(x => `
        <div class="hp-item">
          <button class="hp-q" data-ejemplo="${esc(x.q)}"
                  data-cargo="${esc(x.cargo || '')}">${esc(x.q)}</button>
          <div class="hp-pie">
            <span class="hp-badge">${esc(CARGO_ETIQUETA[x.cargo] || x.cargo || 'Presidencial')}</span>
            ${x.n ? `<span>${x.n} resultado${x.n === 1 ? '' : 's'}</span>` : ''}
            <span class="hp-fecha">${esc(cuando(x.ts))}</span>
            <button class="hp-quitar" data-olvidar="${esc(x.q)}" title="Quitar">✕</button>
          </div>
        </div>`).join('')
        : '<div class="hp-vacio">Todavía no has buscado nada.</div>'}
    </div>`;
}

/* ── pantallas ─────────────────────────────────────────────── */
/* ── qué se puede preguntar ──────────────────────────────────────
   El buscador entiende bastante más de lo que se adivina mirándolo. Sin
   esta pantalla, el usuario prueba dos frases y se queda con la idea de
   que es un buscador de nombres.
   ─────────────────────────────────────────────────────────────── */
let ayudaVolver = null;      // lo que habia antes de abrir la ayuda

const AYUDA = `
<div class="bs-ayuda">
  <button class="bs-ayuda-x" data-cerrar-ayuda>&#10005; Cerrar</button>

  <p class="uso-intro">Escriba la pregunta como se le ocurra formularla. El
     sistema identifica en la frase qué filtrar, cómo ordenar y qué mostrar,
     sin necesidad de comandos ni de una sintaxis particular.</p>
  <div class="ej">
    <button data-ejemplo="distritos donde ganó Mulino">distritos donde ganó Mulino</button>
    <button data-ejemplo="centros con más de 5000 votantes">centros con más de 5000 votantes</button>
    <button data-ejemplo="distritos con más nulos">distritos con más nulos</button>
    <button data-ejemplo="actas en penales">actas en penales</button>
  </div>

  <div class="bs-ayuda-sep"><span>Referencia completa</span></div>

  <p>La consulta puede escribirse en lenguaje natural. El buscador extrae de
     la frase lo que ya está indicado —nivel, candidato, cifra, lugar— y
     ordena el resultado en función de ello. Estos elementos pueden
     combinarse.</p>

  <h5>Por nivel</h5>
  <div class="ej">
    <button data-ejemplo="provincias donde gana Mulino">provincias</button>
    <button data-ejemplo="distritos con menor participación">distritos</button>
    <button data-ejemplo="corregimientos con más del 10% de nulos">corregimientos</button>
    <button data-ejemplo="centros de Arraiján">centros</button>
    <button data-ejemplo="mesas donde estuvo más reñido">mesas</button>
  </div>

  <h5>Por lugar</h5>
  <div class="ej">
    <button data-ejemplo="quién ganó en Herrera">en Herrera</button>
    <button data-ejemplo="centros de Tocumen">de Tocumen</button>
    <button data-ejemplo="corregimientos de Ngäbe Buglé">de Ngäbe Buglé</button>
  </div>

  <h5>Por candidato</h5>
  <div class="ej">
    <button data-ejemplo="distritos donde ganó Zulay">donde ganó X</button>
    <button data-ejemplo="centros donde Mulino queda segundo">queda segundo</button>
    <button data-ejemplo="mesas donde Mulino queda último">queda último</button>
    <button data-ejemplo="actas donde Mulino sacó 0 votos">sacó 0 votos</button>
    <button data-ejemplo="corregimientos donde Zulay sacó más de 1000 votos">más de N votos</button>
  </div>

  <h5>Por cifra</h5>
  <div class="ej">
    <button data-ejemplo="distritos con participación menor al 70%">participación</button>
    <button data-ejemplo="corregimientos con más del 10% de nulos">nulos y blancos</button>
    <button data-ejemplo="centros con más de 5000 votantes">votantes</button>
    <button data-ejemplo="corregimientos con margen menor a 2 puntos">margen</button>
    <button data-ejemplo="centros donde el ganador superó el 60%">% del ganador</button>
  </div>

  <h5>Sin especificar cifras</h5>
  <div class="ej">
    <button data-ejemplo="provincias donde se da casi un empate">casi un empate</button>
    <button data-ejemplo="distritos donde arrasó alguien">arrasó</button>
    <button data-ejemplo="corregimientos con mucho ausentismo">mucho ausentismo</button>
    <button data-ejemplo="dónde se pierden votos">se pierden votos</button>
  </div>

  <h5>Comportamiento fuera de lo normal</h5>
  <p class="sub">El sistema compara cada mesa con <b>aquello con lo que es
     comparable</b> —las demás mesas de su centro, de su corregimiento, de su
     provincia— y señala las que se apartan. No equivale a "las mesas con
     más nulos del país": una mesa con 9% de nulos donde sus 77 vecinas
     registran 1,4% no figura en ningún ranking nacional, y es la que
     conviene examinar. Las que cuentan con una explicación conocida
     —cárceles, hospitales, centros sin padrón— quedan excluidas de la
     lista.</p>
  <div class="ej">
    <button data-ejemplo="qué mesas se comportaron distinto a su entorno">se aparta de su entorno</button>
    <button data-ejemplo="mesas de Chiriquí que se comportaron distinto a su entorno">acotado a una provincia</button>
    <button data-ejemplo="dónde se concentran las anomalías">dónde se concentran</button>
  </div>

  <h5>Actas con resultados idénticos</h5>
  <p class="sub">Al voto exacto, ninguna de las 7.572 coincide con otra, y
     esa ausencia de coincidencias es en sí una respuesta. Redondeando al
     punto porcentual se identifican cinco parejas.</p>
  <div class="ej">
    <button data-ejemplo="actas que tengan el mismo resultado">mismo resultado</button>
    <button data-ejemplo="actas donde los resultados son iguales porcentualmente">mismo porcentaje</button>
  </div>

  <h5>Por partido, no solo por candidato</h5>
  <p class="sub">En la elección presidencial, las candidaturas se identifican
     por apellido, pero detrás hay alianzas: el PRD y MOLIRENA respaldaron a
     Carrizo, R.M. a Mulino, y C.D. junto al Panameñista a Roux. La consulta
     admite cualquiera de los dos nombres.</p>
  <div class="ej">
    <button data-ejemplo="actas donde ganó el PRD">el PRD</button>
    <button data-ejemplo="actas donde ganó R.M.">R.M.</button>
    <button data-ejemplo="distritos donde ganó José Raúl Mulino">nombre completo</button>
  </div>

  <h5>Por circuito electoral</h5>
  <p class="sub">Es la división utilizada para repartir los escaños, y no
     coincide con distrito ni corregimiento.</p>
  <div class="ej">
    <button data-ejemplo="mesas del circuito 8-6">un circuito</button>
    <button data-ejemplo="actas agrupadas por circuito">agrupadas por circuito</button>
  </div>

  <h5>Por tipo de local</h5>
  <div class="ej">
    <button data-ejemplo="centros de votación en penales">cárceles</button>
    <button data-ejemplo="centros de votación en hospitales">hospitales</button>
    <button data-ejemplo="centros en universidades">universidades</button>
    <button data-ejemplo="votación en casas comunales">casas comunales</button>
  </div>

  <h5>Combinando varios criterios</h5>
  <div class="ej">
    <button data-ejemplo="colegios de Arraiján con más de 3000 votantes">lugar + nivel + cifra</button>
    <button data-ejemplo="centros donde Mulino sacó 0 votos y Zulay no ganó">dos condiciones</button>
    <button data-ejemplo="escuelas de Veraguas donde Mulino ganó con más de 50%">lugar + candidato + %</button>
  </div>

  <h5>Cuando la pregunta admite más de una interpretación</h5>
  <p class="sub">Algunas frases admiten dos lecturas igualmente válidas y
     opuestas entre sí. En vez de elegir una de forma silenciosa, el sistema
     <b>pregunta</b>: presenta ambas con sus primeros resultados para que la
     decisión se tome con esa información. Ocurre con "<b>mejor</b>" —¿en
     porcentaje o en votos?—, con "<b>se pierden votos</b>" —¿anulados o
     ausentismo?—, con "<b>agrupar</b>" —¿repartir el resultado o localizar
     dónde se concentra?— y con "<b>ciudades</b>", que no constituye una
     división electoral en Panamá.</p>
  <div class="ej">
    <button data-ejemplo="dónde le fue mejor a Mulino">dónde le fue mejor</button>
    <button data-ejemplo="dónde se pierden votos">se pierden votos</button>
    <button data-ejemplo="ciudades con menos votos">ciudades</button>
  </div>

  <h5>Cuando falta especificar el nivel</h5>
  <p class="sub">Ciertas consultas dejan sin resolver a qué nivel geográfico
     se refiere el resultado —provincia, distrito, corregimiento, centro o
     acta—, y esa elección puede cambiar por completo la respuesta. En esos
     casos, el sistema solicita precisar el nivel antes de continuar.</p>
  <div class="ej">
    <button data-ejemplo="dónde hubo más ausentismo">sin nivel indicado</button>
  </div>

  <h5>"Panamá" como país o como provincia</h5>
  <p class="sub">El nombre corresponde tanto al país en su totalidad como a
     una de sus dieciséis provincias. Cuando una consulta lo utiliza sin
     mayor precisión, el sistema solicita indicar a cuál de los dos se
     refiere, salvo que la propia frase ya lo aclare —por ejemplo, al
     mencionar "la provincia de Panamá".</p>
  <div class="ej">
    <button data-ejemplo="quién ganó en Panamá">quién ganó en Panamá</button>
  </div>

  <h5>Consultas que cruzan resultados con atributos personales</h5>
  <p class="sub">Preguntas que relacionan el resultado electoral con
     condición económica, raza, etnia, género o religión no se ejecutan como
     una búsqueda ordinaria. El resultado de una zona no indica cómo votó
     cada persona dentro de ella —es la llamada falacia ecológica—, y ese
     tipo de cruce puede inducir a una conclusión equivocada sobre un grupo
     de personas. El sistema explica esta limitación en lugar de producir un
     resultado.</p>
  <div class="ej">
    <button data-ejemplo="cómo votó la gente de bajos recursos">bajos recursos</button>
  </div>

  <h5>Verificación en blockchain</h5>
  <p class="sub">Las 22.382 actas correspondientes a los tres procesos
     electorales están registradas en redes públicas. Al abrir cualquiera de
     ellas, una pestaña permite descargar el acta publicada en IPFS,
     recalcular su hash y comprobar que no ha sido modificada, con enlaces a
     LNET, Rollux e IPFS para una verificación independiente.</p>

  <p class="fino">La consulta admite errores de tipeo y omisión de tildes.
     La información que no forma parte de los datos disponibles
     —financiación de campaña, encuestas, biografías de candidatos, hora de
     instalación de las mesas— se indica como tal en lugar de inferirse: la
     única fuente son los resultados oficiales del Tribunal Electoral.</p>

  <div class="bs-ayuda-sep"><span>Cómo funciona por dentro</span></div>

  <p>El sistema no envía cada pregunta a un modelo de lenguaje para que
     genere una respuesta token a token. Esa vía es computacionalmente cara
     y su costo crece de forma lineal con la longitud de la respuesta,
     multiplicado por el número de consultas simultáneas — inviable a la
     escala que exige un servicio público. En su lugar, cada pregunta se
     reduce a <b>un vector de 1024 números</b> mediante un modelo de
     embeddings (<code>bge-m3</code>), y la respuesta se decide comparando
     ese vector contra un conjunto ya calculado, no generando texto nuevo.
     El costo de responder pasa de ser proporcional al lenguaje a ser
     proporcional al <b>álgebra lineal</b>: una multiplicación de matrices,
     una operación en la que el hardware moderno es órdenes de magnitud más
     eficiente.</p>

  <div class="bs-diagrama" data-mermaid>
%%{init: {'theme':'base', 'themeVariables': {
  'background': '#ffffff',
  'primaryColor': '#f5f6f8',
  'primaryTextColor': '#141a21',
  'primaryBorderColor': '#dce0e6',
  'lineColor': '#5B8DEF',
  'clusterBkg': '#ffffff',
  'clusterBorder': '#dce0e6',
  'edgeLabelBackground': '#ffffff',
  'fontFamily': 'Barlow, system-ui, sans-serif'
}}}%%
graph LR
  subgraph F1[" Fase 1 · Indexar — usa GPU, por lotes "]
    A[Datos electorales<br/>y frases de ejemplo] --> B[(Índice vectorial)]
  end
  subgraph F2[" Fase 2 · Responder — sin GPU, por consulta "]
    C[Pregunta] --> D[Comparación de vectores] --> E[Resultado]
  end
  B -. índice ya construido .-> D

  style F1 fill:#ffffff,stroke:#dce0e6,color:#141a21
  style F2 fill:#ffffff,stroke:#dce0e6,color:#141a21
  style A fill:#f5f6f8,stroke:#dce0e6,color:#141a21
  style B fill:#f5f6f8,stroke:#dce0e6,color:#141a21
  style C fill:#f5f6f8,stroke:#dce0e6,color:#141a21
  style D fill:#f5f6f8,stroke:#dce0e6,color:#141a21
  style E fill:#f5f6f8,stroke:#dce0e6,color:#141a21
  </div>

  <p class="sub">En la <b>Fase 1</b>, cada unidad geográfica y cada frase
     de ejemplo de intención se convierten en su vector mediante el mismo
     modelo de embeddings, y se guardan indexados en Milvus. Es un proceso
     por lotes: se ejecuta cuando cambian los datos o el vocabulario
     reconocido, no tiene que responder a nadie en el momento y puede
     tomarse el tiempo que haga falta. Es la única fase que usa GPU.</p>

  <p class="sub">En la <b>Fase 2</b>, la pregunta se vectoriza una sola vez
     y se compara contra ese índice mediante <b>similitud coseno</b>: el
     coseno del ángulo entre dos vectores normalizados, que equivale a su
     producto escalar. La categoría ganadora es la del ejemplo más cercano
     —un vecino más próximo con k = 1—, no un promedio de categoría. La
     puntuación se compara contra dos umbrales calibrados sobre el propio
     corpus de preguntas: por encima de 0,62 y con al menos 0,05 de ventaja
     sobre la segunda mejor coincidencia, la intención se ejecuta de forma
     directa; entre 0,60 y ese umbral, el sistema pregunta antes de decidir
     en lugar de arriesgar una interpretación débil. Ninguna de estas
     operaciones requiere GPU: es una multiplicación de matrices de unas
     pocas centenas de filas, resuelta en milisegundos sobre CPU.</p>

  <p class="sub">Sobre la intención ya resuelta actúa un extractor
     determinista, ajeno al modelo de embeddings: expresiones regulares y
     reglas de texto identifican nivel, candidato, umbrales numéricos,
     conectores lógicos y negaciones, y las traducen a una expresión de
     filtrado sobre Milvus. Es la combinación de ambos mecanismos —
     clasificación por vectores para la intención, extracción determinista
     para las condiciones exactas— la que permite responder con precisión
     sin necesidad de que un modelo de lenguaje razone sobre cada
     pregunta.</p>
</div>`;

/* ── historial ──────────────────────────────────────────────────
   En reposo se muestran las ultimas busquedas del propio usuario, no
   una lista de ejemplos: los ejemplos se leen como un menu cerrado de
   lo que el buscador admite, y aqui admite casi cualquier cosa.
   ─────────────────────────────────────────────────────────────── */
const CLAVE_HIST = 'vl-pa-historial';
const MAX_HIST = 40;       // el panel las muestra todas; en reposo caben unas pocas
const CORTE = 64;          // caracteres antes de truncar la pastilla

/** Cada entrada guarda con qué cargo y cuándo se preguntó. */
function historial() {
  try {
    const bruto = JSON.parse(localStorage.getItem(CLAVE_HIST) || '[]');
    // el formato anterior era una lista de textos sueltos
    return bruto.map(x => typeof x === 'string' ? { q: x } : x).filter(x => x && x.q);
  } catch { return []; }
}
function recordar(q, n) {
  q = (q || '').trim();
  if (q.length < 3) return;
  const h = historial().filter(x => x.q.toLowerCase() !== q.toLowerCase());
  h.unshift({ q, cargo: estado.cargo || '', n: n || 0, ts: Date.now() });
  try { localStorage.setItem(CLAVE_HIST, JSON.stringify(h.slice(0, MAX_HIST))); } catch {}
}
function olvidar(q) {
  try {
    localStorage.setItem(CLAVE_HIST,
      JSON.stringify(historial().filter(x => x.q !== q)));
  } catch {}
}
const cortar = t => t.length > CORTE ? t.slice(0, CORTE - 1) + '…' : t;
const cuando = ts => {
  if (!ts) return '';
  const d = new Date(ts);
  const hoy = d.toDateString() === new Date().toDateString();
  const hora = d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  return hoy ? 'hoy ' + hora
             : d.toLocaleDateString('es', { day: 'numeric', month: 'short' }) + ' ' + hora;
};

function inicio() {
  const h = historial();
  if (!h.length) { cuerpo.innerHTML = ''; return; }
  // En reposo caben unas tres filas; el resto se ve en el panel lateral,
  // donde ademas cabe la pregunta entera con su cargo y su fecha.
  cuerpo.innerHTML = `
    <div class="bs-hist-cab">
      <span class="eti">Recientes</span>
      <button class="bs-vermas" data-vermas>Ver todas (${h.length})</button>
    </div>
    <div class="bs-hist">
      ${h.map(x => `<span class="bs-pill">
          <button data-ejemplo="${esc(x.q)}" data-cargo="${esc(x.cargo || '')}"
                  title="${esc(x.q)}">
            <em>${esc(CARGO_ETIQUETA[x.cargo] || 'Presidencial')}</em>
            <span class="bs-pill-q">${esc(x.q)}</span>
          </button>
          <button class="x" data-olvidar="${esc(x.q)}" title="Quitar">✕</button>
        </span>`).join('')}
    </div>`;
}


/* ── acotar después de ver ───────────────────────────────────────
   "Casi un empate" no dice cuánto. En vez de preguntar antes -- obligando a
   elegir un número sin saber qué rango existe -- se responde y se ofrece
   afinar sobre lo que ya está en pantalla. Los cortes salen de los propios
   resultados, así que siempre dejan algo dentro.
   ─────────────────────────────────────────────────────────────── */
const UNIDAD_CAMPO = {
  margen: '%', participacion: '%', pct_ganador: '%', pct_perdido: '%',
};
const NOMBRE_CAMPO = {
  margen: 'margen', participacion: 'participación', pct_ganador: '% del ganador',
  pct_perdido: '% perdido', votantes: 'votantes', padron: 'padrón',
  validos: 'votos válidos', votos_ganador: 'votos del ganador',
};

/** Redondea a un número "de los que diría una persona". */
function bonito(v) {
  if (v >= 1000) return Math.round(v / 500) * 500;
  if (v >= 100)  return Math.round(v / 50) * 50;
  if (v >= 10)   return Math.round(v);
  if (v >= 1)    return Math.round(v * 2) / 2;
  return Math.round(v * 10) / 10;
}

function cortes(valores, asc) {
  const v = valores.filter(x => typeof x === 'number').sort((a, b) => a - b);
  if (v.length < 3) return [];
  // Sin recorrido no hay nada que acotar: si las doce filas van de 7.079 a
  // 10.358 -- el mayor no llega a metro y medio del menor -- cualquier corte
  // parte la lista casi por la mitad y no responde a ninguna pregunta. Los
  // cortes solo ayudan cuando los valores se reparten de verdad.
  if (v[v.length - 1] < v[0] * 3) return [];
  // tres posiciones del recorrido; con `asc` interesan los bajos
  const pos = asc ? [.25, .5, .75] : [.75, .5, .25];
  const brutos = pos.map(p => v[Math.min(v.length - 1, Math.floor(p * v.length))]);
  return [...new Set(brutos.map(bonito))].filter(x => x > 0);
}

function barraAcotar(d) {
  const orden = d.orden;
  if (!orden || !ultimos.length) return '';
  const [campo, sentido] = orden;
  if (!NOMBRE_CAMPO[campo]) return '';
  // si el usuario ya puso un umbral sobre ese campo, no hay nada que sugerir
  const yaHay = (d.pistas && d.pistas.condiciones || [])
    .some(c => c.tipo === 'umbral' && c.campo === campo);
  if (yaHay) return '';

  const asc = sentido === 'asc';
  // Solo las filas del MISMO nivel que se está viendo: mezclar provincias y
  // centros daba cortes de 145.500 para una lista de centros, donde el mayor
  // tiene 10.358 -- un umbral que no filtra nada o lo filtra todo.
  const nivelVisto = ultimos.length ? ultimos[0].nivel : null;
  const cs = cortes(ultimos.filter(r => r.nivel === nivelVisto)
                           .map(r => r[campo]), asc);
  if (!cs.length) return '';
  const op = asc ? '<' : '>';
  const u = UNIDAD_CAMPO[campo] || '';
  return `<div class="bs-acotar">
    <span>Ordenados por ${esc(NOMBRE_CAMPO[campo])}. ¿Solo los de
      ${asc ? 'menos' : 'más'} de</span>
    ${cs.map(v => `<button data-filtro="${esc(campo)} ${op} ${v}">${v}${u}</button>`).join('')}
    <button class="quitar" data-filtro="">todos</button>
  </div>`;
}

function medidor(score) {
  // El rango útil medido en este índice va de 0.35 a 1.0, no de 0 a 1.
  const p = Math.max(0, Math.min(1, (score - 0.35) / 0.55));
  const n = Math.round(p * 10);
  const clase = score >= 0.62 ? '' : score >= 0.5 ? 'media' : 'baja';
  return `<span class="bs-medidor ${clase}">${
    Array.from({ length: 10 }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')
  }<span>${Math.round(score * 100)}%</span></span>`;
}

function filaUnidad(r, metrica) {
  // -1 en participacion significa "no aplica" (sin padron), no cero
  const esPct = metrica && (metrica.startsWith('pct') || metrica === 'participacion'
                            || metrica === 'margen');
  const indef = metrica === 'participacion' && r[metrica] < 0;
  // al agrupar, lo que importa de cada unidad es cuantas coincidencias
  // aporta: es el dato por el que se la esta mostrando
  // Al agrupar, el dato por el que se muestra esa unidad es CUANTAS
  // coincidencias aporta, no su propia metrica: se pidieron actas y esto es
  // el distrito que las contiene.
  // "1 de sus actas" no dice nada: 3 de 3 es el centro entero y 1 de 12 es
  // una rareza. El denominador es lo que convierte el numero en un dato.
  const cuantas = (NIVEL[(estado.nivelPedido || 5)] || 'unidades').toLowerCase();
  // Margen 0 no es un margen minusculo: es que nadie gano. Mostrar "0,0%
  // margen" parece un error de calculo cuando es justo el hallazgo.
  const emp = empatados(r.vec, (estado.grupos || []).map(g => g.nombre));
  const val = r.coincidencias
    ? `<div class="a">${fmt(r.coincidencias)}${
         r.de_total ? ` <span class="dt">de ${fmt(r.de_total)}</span>` : ''}</div>
       <div class="b">${r.de_total ? 'actas' : 'de sus actas'}</div>`
    : emp && metrica === 'margen'
      ? `<div class="a emp">Empate</div>
         <div class="b">${emp.length} candidaturas</div>`
    : metrica && r[metrica] !== undefined
      ? `<div class="a">${indef ? 'n/d' : (esPct ? f1(r[metrica]) + '%' : fmt(r[metrica]))}</div>
         <div class="b">${esc(metrica.replace('pct_', '% ').replace('_', ' '))}</div>`
      : `<div class="a">${fmt(r.votantes)}</div><div class="b">votantes</div>`;
  return `<div class="bs-fila" data-ir="${esc(r.geo_id)}">
    <span class="bs-niv">${NIVEL[r.nivel] || ''}</span>
    <div class="med">
      <div class="nom">${esc(r.nombre)}</div>
      <div class="rut">${esc(r.contexto || '')}${r.ganador
        // En una fila AGRUPADA el ganador es el del grupo, no el de las
        // actas que cumplen: en "actas donde gano PRD" agrupado por centro
        // salia "gana Mulino" y parecia que el filtro habia fallado. Era
        // cierto -- ese centro lo gano Mulino y una de sus mesas el PRD --
        // pero se leia al reves.
        ? (emp
            // no "gana Mulino": con los mismos votos, quien sale primero lo
            // hace por su posicion en la lista de candidaturas, no por votos
            ? ` · <b>empatan ${esc(emp.length > 2
                  ? emp.slice(0, -1).join(', ') + ' y ' + emp[emp.length - 1]
                  : emp.join(' y '))}</b> con
                ${fmt(Math.max(...(r.vec || [0])))} votos`
          : r.coincidencias
            ? ` · ${GENERO[r.nivel] || 'el grupo lo'} ganó
                ${esc(r.ganador)} ${f1(r.pct_ganador)}%`
            : ` · gana ${esc(r.ganador)} ${f1(r.pct_ganador)}%`)
        : ''}</div>
    </div>
    <div class="der">${val}</div>
    <button class="bs-ver" data-ver="${esc(r.geo_id)}"
            title="Ver los resultados de esta unidad">&#9636;</button>
    ${C.tiene(r.geo_id)
      ? `<button class="bs-mas ya" data-del="${esc(r.geo_id)}"
                 title="Quitar de la selección"><span class="v">✓</span><span class="x">✕</span></button>`
      : `<button class="bs-mas" data-add="${esc(r.geo_id)}"
                 title="Añadir a la selección">+</button>`}
  </div>`;
}

function pintar(d) {
  const i = d.intencion || {};

  // El experto responde una pregunta que el buscador no puede: no "las
  // mesas con mas nulos del pais" sino "las que se salen de SU entorno".
  // La lista llega ya priorizada y con lo estructural apartado.
  if (d.modo === 'comportamiento') { pintarComportamiento(d.acotado || {}); return; }

  // Que NO haya coincidencias es la respuesta, no un vacío. Con nueve
  // candidaturas y cientos de votos, dos actas con el mismo reparto serían
  // sospechosas: decir "ninguna" informa más que devolver las parecidas y
  // dejar creer que son iguales.
  if (d.modo === 'semejanza') { pintarSemejanza(!!d.porcentual); return; }

  // Un candidato que no compite en el cargo activo: antes se perdia la
  // condicion en silencio y salia una lista que parecia correcta.
  // Cero resultados con un candidato reconocido no es una averia: es la
  // respuesta. Carrizo -- la alianza PRD-MOLIRENA -- ganó 69 mesas y ningún
  // distrito. Sin decirlo, una lista vacía parece un fallo del buscador.
  if (d.vacio_explicado) {
    const v = d.vacio_explicado;
    const NIV = {1: 'provincia', 2: 'distrito', 3: 'corregimiento',
                 4: 'centro', 5: 'mesa'};
    const donde = NIV[v.nivel] || 'unidad';
    cuerpo.innerHTML = `
      <div class="bs-vacio respuesta">
        <h4>${esc(v.candidatura)} no ganó en ningún ${esc(donde)}</h4>
        ${v.partido ? `<p class="fino">${esc(v.partido)} se presentó a la
          presidencia dentro de la candidatura de
          <b>${esc(v.candidatura)}</b>.</p>` : ''}
        <p>Puede haber ganado en unidades más pequeñas: prueba con
           <b>actas donde ganó ${esc(v.partido || v.candidatura)}</b>.</p>
      </div>`;
    return;
  }

  // Una sigla que no existe en ningun cargo: antes se ignoraba y salia el
  // ranking general, doce filas que no responden a lo preguntado y lo
  // parecen. Es el fallo mas peligroso porque no se nota.
  if (d.modo === 'sigla_desconocida') {
    cuerpo.innerHTML = `
      <div class="bs-vacio respuesta">
        <h4>No hay ninguna candidatura llamada “${esc(d.sigla)}”</h4>
        <p>En presidencial las candidaturas son <b>Mulino, Lombana, Torrijos,
           Roux, Carrizo</b> y <b>Zulay</b>; en alcaldía y representante son
           partidos: <b>PRD, R.M., C.D., MOLIRENA, MOCA, PAN, POPULAR</b>.</p>
        <p class="fino">También valen los nombres completos y las formas
           largas: “Realizando Metas”, “Cambio Democrático”, “José Raúl
           Mulino”.</p>
      </div>`;
    return;
  }

  if (d.modo === 'candidato_ausente') {
    const f = d.faltante || {};
    const CARGO = { 'PA2024': 'Presidencial', 'PA2024-ALCALDE': 'Alcaldía',
                    'PA2024-REPRESENTANTE': 'Representante' };
    cuerpo.innerHTML = `
      <div class="bs-vacio respuesta">
        <h4>${esc(f.nombre)} no se presenta en este proceso</h4>
        <p>Estás consultando <b>${esc(CARGO[eleccionActual()] || '')}</b>, y ahí
           las candidaturas son partidos, no personas.</p>
        <button data-ir-cargo="${esc(f.esta_en)}">Buscarlo en
          ${esc(CARGO[f.esta_en] || f.esta_en)}</button>
      </div>`;
    return;
  }

  // Ambigüedad de interpretación: la pregunta admite dos respuestas
  // correctas y opuestas. Se ofrecen las dos en vez de elegir en silencio.
  // Una duda de interpretacion se plantea CONVERSANDO, no con un formulario:
  // el sistema no ha fallado, esta preguntando. La barra de busqueda se
  // pliega mientras dura -- con dos sitios donde escribir no se sabria cual
  // manda -- y la consulta pasa a ser la burbuja de arriba.
  if (d.modo === 'ambigua' && (d.ambigua || d.nivel_opciones)) {
    pintarConversacion(d.ambigua, d.nivel_opciones);
    return;
  }

  if (d.modo === 'no_entendido') {
    cuerpo.innerHTML = `
      <div class="bs-tira baja"><span class="eti">No encontré</span>
        <span class="lee">Esto no está en los datos</span>${medidor(i.score || 0)}</div>
      <div class="bs-vacio">
        <p>La fuente son los resultados oficiales del Tribunal Electoral:
           votos, padrón y participación por unidad.</p>
      </div>`;
    return;
  }

  // Cruce con condicion economica: se BLOQUEA directo, sin flujo de
  // preguntas. El diseño anterior (aceptar riesgo, luego pais/provincia)
  // dependia de estado repartido entre el frontend y varias peticiones, y
  // una desincronizacion entre ellas dejaba al usuario en un bucle real:
  // el mismo aviso una y otra vez sin llegar nunca al resultado. Un
  // bloqueo fijo no tiene ese problema -- no hay nada que perder entre un
  // clic y el siguiente porque no hay ningun clic que esperar.
  // El bloqueo cubre cualquier atributo personal -- economico, racial,
  // etnico, de genero, religioso -- no solo dinero. El mensaje se
  // generaliza para no decir "nivel economico" cuando la pregunta fue
  // sobre raza o religion, que seria tan impreciso como el propio cruce
  // que se esta rechazando.
  if (d.modo === 'socioeconomico') {
    cuerpo.innerHTML = `
      <div class="bs-vacio respuesta">
        <h4>Ese cruce puede llevar a una conclusión falsa</h4>
        <p>El resultado electoral de una zona no dice cómo votó cada persona
           dentro de ella (falacia ecológica), así que no comparo resultados
           con atributos personales como nivel económico, raza, etnia,
           género o religión.</p>
        <p class="fino">Prueba sin esa condición: por ejemplo “actas de
           Colón” en vez de “cómo votó tal grupo en Colón”.</p>
      </div>`;
    return;
  }

  // Ambiguedad especifica de "Panama": nombra a la vez el pais y la
  // provincia. Solo se llega aqui despues de aceptar el riesgo economico.
  if (d.modo === 'pais_o_provincia') {
    cuerpo.innerHTML = `
      <div class="bs-vacio respuesta">
        <h4>¿A qué te refieres con “Panamá”?</h4>
        <p class="fino">El nombre es a la vez el país entero y una de sus
           16 provincias.</p>
        <div class="bs-dos" style="padding:15px 0 0">
          <button class="bs-opc" data-pais-o-provincia="pais">
            <div class="k">Nivel nacional</div><div class="t">País completo</div></button>
          <button class="bs-opc" data-pais-o-provincia="provincia">
            <div class="k">Un lugar</div><div class="t">Provincia de Panamá</div></button>
        </div>
      </div>`;
    return;
  }

  // Las condiciones extraídas se muestran junto a la intención: con dos o
  // tres restricciones a la vez, si el usuario no las ve no sabe cuáles se
  // aplicaron ni por qué faltan resultados.
  const p = d.pistas || {};
  // El conector importa: con "y" hay que cumplir las dos, con "o" basta una.
  // Sin verlo, dos filtros y un resultado corto no se distinguen de un
  // filtro mal entendido.
  const cond = (p.condiciones || []).map((c, i) =>
    (i && c.union ? '<em>o</em> ' : i ? '<em>y</em> ' : '') + esc(c.texto));
  if (p.ambito) cond.unshift('en ' + esc(p.ambito.nombre));
  if (p.tipo) cond.unshift('tipo: ' + esc(p.tipo));
  const cab = `<div class="bs-tira"><span class="eti">Voy a</span>
      <span class="lee">${esc(i.titulo || '')}</span>${medidor(i.score || 0)}</div>
      ${(() => {
        // La explicacion va EN la misma fila que los chips, ya visible y
        // recortada: al pie y plegada nadie sospechaba que estaba ahi, y una
        // explicacion que hay que descubrir no explica nada.
        const ex = explicar(d);
        if (!cond.length && !ex.frase) return '';
        return `<div class="bs-cond">
          <span class="eti">Filtrando</span>
          ${cond.map(c => `<span class="bs-chip">${c}</span>`).join('')}
          ${ex.frase ? `
            <details class="bs-expl">
              <summary><span class="fr">${esc(ex.frase)}</span></summary>
              <div class="bs-expl-cuerpo">
                ${ex.notas.map(n => `<p>${n}</p>`).join('')}
                <p class="fino">Si no es lo que buscabas, prueba a nombrar el
                   nivel (“distritos”, “actas”) o el lugar en la propia
                   pregunta.</p>
              </div>
            </details>` : ''}
        </div>`;
      })()}`;

  if (d.modo === 'preguntar') {
    // Sin resultados debajo: enseñarlos antes de que el usuario elija da por
    // buena una interpretación que todavía se le está preguntando, y encima
    // son los de la lectura que el sistema prefiere. Primero decide.
    cuerpo.innerHTML = cab + `<div class="bs-dos">${d.opciones.map(o =>
      `<button class="bs-opc" data-accion="${esc(o.accion)}">
         <div class="k">Interpretar como</div>
         <div class="t">${esc(o.titulo)}</div>
         <div class="p">confianza ${Math.round(o.score * 100)}%</div>
       </button>`).join('')}</div>
      <div class="bs-vacio"><p>Elige cómo interpretar la pregunta para ver los resultados.</p></div>`;
    return;
  }

  const n = (d.resultados || []).length;
  ultimos = d.resultados || [];
  ultimaRespuesta = d;
  // "Todas o elijo": con pocos resultados no se pregunta nada -- preguntar
  // por tres cosas es más fricción que utilidad. Con muchos, no se ofrece
  // añadirlas todas: eso no es una selección, es una búsqueda mal acotada.
  // Con pocos resultados no hay nada que preguntar, pero añadirlos de golpe
  // sigue siendo útil: antes desaparecía el botón y había que ir uno a uno.
  const hay = C.cuantos();
  const acciones = !n ? '' : n > C.GRANDE
    ? `<div class="bs-acciones larga">
         <span>${n} resultados: demasiados para una selección. Acota la búsqueda
               o añade los que te interesen con el +.</span></div>`
    : `<div class="bs-acciones">
         <button class="bs-todas" data-todas>Agregar todos</button>
         <button class="bs-elegir" data-reemplazar
                 title="Vacía la selección actual y deja solo estos">Reemplazar todos</button>
         <!-- "Selección vacía" no informaba de nada: los botones de al lado
              ya dicen que no hay nada seleccionado, y en una pantalla recién
              respondida el aviso se leía como si algo hubiera fallado. Solo
              se dice cuando SÍ hay algo, que es lo que conviene saber antes
              de pulsar "reemplazar". -->
         ${hay ? `<span class="bs-nota">Ya hay ${hay} en la selección</span>` : ''}
       </div>`;

  // Cuantos CUMPLEN, no cuantos se ven: en observacion electoral no es lo
  // mismo que haya 4 mesas raras a que haya 200, y con "12 resultados" a
  // secas esa diferencia se perdia.
  agrupadoActual = d.agrupado_por != null ? String(d.agrupado_por) : agrupadoActual;
  const total = d.total || n;
  const hayMas = total > n;
  const cabecera = hayMas
    ? `${n} de ${total} resultados`
    : `${n} resultado${n === 1 ? '' : 's'}`;

  // Los botones de "ver más" van ARRIBA, junto al conteo del que hablan: al
  // final de la lista había que recorrer doce filas para enterarse de que
  // existían, y con 85 resultados eso es justo lo que no se quiere hacer.
  const masBtns = hayMas
    ? `<span class="bs-mas-btns">
         <button data-mas="${Math.min(total, n + 25)}">+25</button>
         <button data-mas="${Math.min(total, 200)}">${
           total > 200 ? 'Ver 200' : `Ver ${total}`}</button>
       </span>`
    : '';

  /* Agrupación pedida ("actas agrupadas por distrito"). Se calcula sobre
     TODO lo que cumple, no sobre las doce filas visibles: la pregunta es
     dónde se concentran, y con una muestra no se responde. */
  const NOMBRE_NIVEL = {1: 'provincia', 2: 'distrito', 3: 'corregimiento',
                        4: 'centro', circuito: 'circuito', tipo: 'tipo'};
  const gr = d.grupos || [];
  // Se puede cambiar el criterio sobre la marcha: quien pregunta no sabe de
  // antemano si lo revelador es el distrito o la provincia, y reescribir la
  // consulta entera para probarlo es una barrera tonta.
  const nivelMin = Math.min(...(d.resultados || []).map(r => r.nivel), 5);
  const agr = d.agrupado_por;
  const opciones = [[1, 'provincia'], [2, 'distrito'], [3, 'corregimiento'],
                    [4, 'centro'], ['circuito', 'circuito'], ['tipo', 'tipo']]
    .filter(([k]) => typeof k !== 'number'
                     || k < (agr != null ? 5 : nivelMin));
  // Desagrupar ya funcionaba -- pulsar el activo lo quita -- pero nada lo
  // decia: se veia un boton encendido y ninguna salida evidente. Ahora el
  // activo lleva una ✕ y lo anuncia.
  const chips = opciones.map(([k, nm]) => {
    const on = String(agr) === String(k);
    return `<button data-agrupar="${k}" class="${on ? 'on' : ''}"
      title="${on ? 'Quitar la agrupación' : 'Agrupar por ' + nm}"
      >${nm}${on ? ' <span class="qx">&#10005;</span>' : ''}</button>`;
  }).join('');

  const bloqueGrupos = (n || gr.length) ? `
    <div class="bs-grupos">
      <div class="bs-grupos-cab">
        <span>${agr != null && d.coincidencias_totales
          ? `${fmt(d.coincidencias_totales)} coincidencias repartidas en ${
             fmt(d.total)} ${esc(NOMBRE_NIVEL[agr] || '')}s
             <b class="quitar" data-agrupar="${esc(String(agr))}"
                >· ver sin agrupar</b>`
          : 'Ver agrupado por'}</span>
        <span class="bs-agrupar">${chips}</span>
      </div>
      ${gr.length ? gr.map(g => `<div class="bs-grupo-f">
          <span class="n">${esc(g.nombre)}</span>
          <span class="c">${fmt(g.n)}</span>
          <span class="m">peor ${f1(g.mejor)}% · media ${f1(g.media)}%</span>
        </div>`).join('') : ''}
    </div>` : '';

  cuerpo.innerHTML = cab + acciones + barraAcotar(d) + bloqueGrupos +
    `<div class="bs-grupo">
       <span><b>${n}</b>${hayMas ? ` de <b>${total}</b>` : ''} resultado${
         total === 1 ? '' : 's'}${
       i.metrica ? ` · <span class="ord">por ${esc(i.metrica.replace('pct_', '% ').replace('_', ' '))}</span>` : ''}</span>
       ${masBtns}
     </div>` +
    (n ? d.resultados.map(r => filaUnidad(r, i.metrica)).join('')
       : `<div class="bs-vacio"><p>Sin coincidencias.</p></div>`);
}

/**
 * Un solo gesto: la selección pasa a ser lo que se está mirando. Se completa
 * el reparto de votos, se arma el grafo y se navega a él -- el mapa marca
 * dónde caen las unidades y el panel izquierdo muestra el agregado.
 */
/**
 * Añadir a la selección NO dibuja nada.
 *
 * Antes se pintaba el grafo al vuelo y salía una vista a medias -- una
 * hilera de provincias sin las unidades elegidas -- que no se entendía ni
 * era lo que nadie había pedido. La selección se arma primero; cómo verla
 * se elige después, en el menú del botón amarillo.
 */
async function mostrarConjunto() {
  if (!C.cuantos()) return;

  // En telefono la barra lateral queda por DEBAJO del mapa al apilarse, asi
  // que tras agregar no se veia la seleccion sino lo que hubiera arriba: la
  // accion parecia no haber hecho nada. Se lleva la vista al panel.
  if (matchMedia('(max-width:640px)').matches) {
    requestAnimationFrame(() => {
      const caja = document.querySelector('.cj');
      if (caja) caja.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  await C.completarVectores();   // deja las cifras listas para cuando se pida
}


let filtroActual = null, agrupadoActual = null;
/* Lo que el usuario ya decidio en la conversacion. Sin recordarlo, cambiar
   la agrupacion o el umbral relanzaba la consulta ORIGINAL -- ambigua otra
   vez -- y devolvia al chat a preguntar lo mismo que ya se habia
   contestado. */
let accionActual = null, nivelActual = null;
// Respuestas a las preguntas encadenadas del cruce economico: primero si
// acepta el riesgo, despues -- solo si Panama es ambiguo -- si se refiere
// al pais o a la provincia. Mismo patron que accionActual/nivelActual.
let aceptaRiesgoActual = null, paisOProvinciaActual = null;

/** La eleccion que corresponde al cargo activo. */
const ELECCION = {
  PRESIDENTE: 'PA2024',
  ALCALDE: 'PA2024-ALCALDE',
  REPRESENTANTE: 'PA2024-REPRESENTANTE',
};
/* "el provincia lo ganó" chirriaba: cada nivel tiene su género y su
   pronombre, y no hay forma de derivarlos de una sola plantilla. */
const GENERO = {
  1: 'la provincia la', 2: 'el distrito lo', 3: 'el corregimiento lo',
  4: 'el centro lo', 5: 'la mesa la',
};

const eleccionActual = () => ELECCION[estado.cargo] || null;
/* del identificador de eleccion al cargo, para poder cambiar de proceso */
const CARGO_DE = Object.fromEntries(
  Object.entries(ELECCION).map(([k, v]) => [v, k]));

/* De dónde viene esta consulta: escrita, elegida en el chat, reagrupada…
   Sin esto el registro no distingue una pregunta nueva de la respuesta a una
   aclaración, y no se puede medir si preguntar sirvió de algo. */
let desdeQue = 'escrita';

async function consultar(q, accion, filtro, limite, agrupar, nivel,
                          aceptaRiesgo, paisOProvincia) {
  desdeQue = (accion || nivel || aceptaRiesgo !== undefined || paisOProvincia)
           ? 'eleccion'
           : agrupar !== undefined ? 'reagrupar'
           : filtro ? 'acotar'
           : q === ultima ? 'repetida' : 'escrita';
  // una consulta NUEVA olvida lo decidido; un reajuste lo conserva
  if (q !== ultima) {
    accionActual = null; nivelActual = null;
    aceptaRiesgoActual = null; paisOProvinciaActual = null;
  }
  if (accion !== undefined && accion !== null) accionActual = accion;
  if (nivel  !== undefined && nivel  !== null) nivelActual  = nivel;
  if (aceptaRiesgo !== undefined) aceptaRiesgoActual = aceptaRiesgo;
  if (paisOProvincia !== undefined) paisOProvinciaActual = paisOProvincia;
  q = (q || '').trim();
  // Una pregunta NUEVA empieza de cero: el criterio de agrupación y el
  // acotado son ajustes sobre un resultado concreto, no preferencias del
  // usuario. Se quedaban pegados, así que tras agrupar por distrito la
  // siguiente consulta salía agrupada aunque no lo pidiera.
  if (q !== ultima && agrupar === undefined) {
    agrupadoActual = null;
    filtroActual = null;
  }
  ultima = q;
  // Un ajuste solo cambia si viene en esta llamada; si no, se conserva el
  // que hubiera (así "+25" no pierde el umbral ni la agrupación activos).
  if (filtro !== undefined) filtroActual = filtro || null;
  if (agrupar !== undefined) agrupadoActual = agrupar || null;
  refrescarLimpiar();
  if (q.length < 2) { reposo(); return; }
  caja.classList.add('escrito');
  cuerpo.innerHTML = `<div class="bs-cargando">Buscando…</div>`;
  try {
    const r = await fetch('api/buscar.php', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q, limite: limite || 12,
                             accion: accionActual || undefined,
                             filtro: filtro || undefined,
                             eleccion: eleccionActual() || undefined,
                             agrupar: agrupadoActual || undefined,
                             nivel: nivelActual || undefined,
                             acepta_riesgo: aceptaRiesgoActual ?? undefined,
                             pais_o_provincia: paisOProvinciaActual || undefined,
                             sesion: SESION, desde: desdeQue }),
    });
    const d = await r.json();
    if (!r.ok || d.ok === false) {
      cuerpo.innerHTML = `<div class="bs-vacio"><h4>El buscador no responde</h4>
        <p>${esc(d.error || 'Error ' + r.status)}</p></div>`;
      return;
    }
    if (ultima === q) {
      pintar(d);
      // solo se recuerda lo que llevo a algo: guardar los tanteos a medio
      // escribir llenaria el historial de basura
      if ((d.resultados || []).length) recordar(q, (d.resultados || []).length);
    }
  } catch (e) {
    cuerpo.innerHTML = `<div class="bs-vacio"><h4>Sin conexión con el buscador</h4>
      <p>${esc(e.message)}</p></div>`;
  }
}

/* ── comportamiento contextual ───────────────────────────────────
   Cada hallazgo se presenta como una afirmación verificable -- "13,16% de
   nulos cuando las 60 mesas de su corregimiento están en 2,1%" -- y no como
   un score. Un número de anomalía no lo puede comprobar nadie; esa frase la
   comprueba cualquiera con los datos delante, que es lo que necesita un
   observador para decidir si va a mirarlo.
   ─────────────────────────────────────────────────────────────── */
/**
 * Pide el reparto real de votos de UNA mesa antes de abrir su detalle.
 * Se usa cuando la unidad viene de un modo que no trae "vec" (p.ej.
 * comportamiento, que solo calcula la señal de anomalia) -- sin esto,
 * el nodo sintetico quedaba con vec:[] Y metricas:null a la vez, y el
 * panel de detalle mostraba cero en todo.
 *
 * api/nodo.php da las mesas de un CENTRO, no de una mesa suelta: el id
 * de mesa es "centro#numero", asi que se pide el centro y se busca la
 * mesa exacta en la respuesta.
 */
async function verDetalleReal(id, u) {
  const centroId = id.split('#')[0];
  const filas = await cargarHijos(estado.cargo, centroId);
  // fila: [id, padre, nombre, nivel, el, em, bl, nl, cen, vec[]]
  const fila = filas.find(f => f[0] === id);
  if (fila) {
    // api/nodo.php devuelve el vec por PARTIDO (12 columnas fijas,
    // PARTIDOS en lib_datos.php), no por CANDIDATURA -- estado.grupos
    // tiene 9 posiciones para presidencial, cada una sumando varias
    // columnas de partido (Mulino = R.M. + ALIANZA, por ejemplo). Sin
    // reagrupar, drawer.js leia estado.grupos[i] con i hasta 11 y
    // fallaba con "Cannot read properties of undefined" en los indices
    // que presidencial no tiene.
    const vecPartidos = fila[9] || [];
    const vecGrupos = (estado.grupos || []).map(g =>
      (g.cols || []).reduce((a, i) => a + (vecPartidos[i] || 0), 0));
    estado.nodos[id] = {
      id: fila[0], padre: null, nombre: fila[2], nivel: fila[3],
      el: fila[4], em: fila[5], bl: fila[6], nl: fila[7],
      cen: fila[8], vec: vecGrupos, metricas: null,
      hijos: [], contexto: u.contexto || '',
    };
  } else {
    // el centro no devolvio esta mesa por algun motivo -- se cae al
    // nodo sintetico de siempre, mejor una vista incompleta que ninguna
    estado.nodos[id] = G.sintetico(u);
  }
}

async function pintarComportamiento(acot) {
  const donde = acot.ambito_nombre ? ` en ${acot.ambito_nombre}` : '';
  cuerpo.innerHTML = `<div class="bs-cargando">Comparando cada mesa con su entorno${
    esc(donde)}…</div>`;
  let d;
  try {
    const e = eleccionActual() || 'PA2024';
    // el recorte que trae la pregunta acota el universo ANTES de priorizar
    // todo lo que traia la pregunta acota el universo ANTES de priorizar
    const p = new URLSearchParams({ eleccion: e, limite: '40' });
    if (acot.ambito) p.set('ambito', acot.ambito);
    if (acot.campo) { p.set('campo', acot.campo); p.set('sentido', acot.sentido || 'asc'); }
    if (acot.agrupar) p.set('agrupar', String(acot.agrupar));
    const r = await fetch(`api/experto.php?${p}`);
    d = await r.json();
  } catch { d = null; }

  if (!d || !d.ok || !d.total) {
    cuerpo.innerHTML = `<div class="bs-vacio"><p>Ninguna mesa${esc(donde)}
      se aparta de su entorno lo bastante como para revisarla.</p></div>`;
    return;
  }

  // El registro de historial normal (mas abajo, junto al fetch principal)
  // solo dispara si d.resultados trae algo -- y este modo NUNCA llega por
  // ahi: pintarComportamiento() hace su propio fetch a experto.php aparte,
  // asi que "mesas raras" nunca se guardaba en el historial pese a dar
  // resultados reales. Se registra aqui mismo, con el total ya disponible.
  recordar(ultima, d.total);

  // se guardan como resultados normales para que "Agregar todos" y el "+"
  // funcionen igual que en cualquier otra busqueda
  ultimos = d.unidades.map(u => ({
    geo_id: u.geo_id, nivel: 5, nombre: u.nombre,
    contexto: u.contexto, ganador: '', pct_ganador: 0,
    participacion: (u.valores || {}).participacion || 0,
    // vec queda SIN definir (no []): un array vacio es "truthy" en JS y
    // engañaba a G.sintetico(), que tomaba la rama de "ya hay vec real"
    // y dejaba tanto vec como metricas vacios a la vez.
  }));

  // El corte del concepto se dice siempre: el usuario no eligio ese numero
  // y sin saberlo no puede juzgar la lista.
  const c = d.corte;
  const ETQ = { margen: 'margen', participacion: 'participación',
                pct_perdido: 'nulos y blancos' };
  const linea = c
    ? `<div class="bs-acotar"><span>De las mesas con ${esc(ETQ[c.campo] || c.campo)}
        ${c.sentido === 'asc' ? 'menor o igual a' : 'mayor o igual a'}
        <b>${f1(c.valor)}</b>${c.campo === 'margen' ? ' pts' : '%'}</span></div>`
    : '';

  const NOMBRE_NIV = {1: 'provincia', 2: 'distrito', 3: 'corregimiento', 4: 'centro'};
  const gr = d.grupos || [];
  const bloqueGr = gr.length ? `
    <div class="bs-grupos">
      <div class="bs-grupos-cab"><span>Repartidos por ${
        esc(NOMBRE_NIV[d.agrupado_por] || 'grupo')} · ${gr.length} con hallazgos</span></div>
      ${gr.map(g => `<div class="bs-grupo-f">
          <span class="n">${esc((g.donde || '').split(',').slice(1, 3).join(',').trim()
                                || g.geo_id)}</span>
          <span class="c">${fmt(g.n)}</span>
        </div>`).join('')}
    </div>` : '';

  cuerpo.innerHTML = linea + bloqueGr + `
    <div class="bs-acciones">
      <button class="bs-todas" data-todas>Agregar todos</button>
      <button class="bs-elegir" data-reemplazar
              title="Vacía la selección actual y deja solo estos">Reemplazar todos</button>
      <span class="bs-nota">${d.total} mesas por revisar</span>
    </div>
    <div class="bs-grupo"><span><b>${d.total}</b> se apartan de su entorno${
      esc(donde)} · <span class="ord">las estructurales quedan fuera</span></span></div>
    ${d.unidades.map(u => {
      // "clave" del experto es "campo_universo" (p.ej. "pct_perdido_provincia"):
      // el campo real es lo que hay antes del ultimo guion bajo del universo
      // conocido. Sin esto, filaUnidad() caia en su respaldo por defecto
      // (fmt(r.votantes)) y como el experto nunca trae votantes, la fila
      // mostraba "0" -- un numero que no significa nada, en vez del dato
      // que de verdad hizo que esa mesa se marcara como rara.
      const _universos = ['centro', 'corregimiento', 'provincia'];
      const _camp = _universos.reduce((c, un) =>
        (u.clave || '').endsWith('_' + un) ? (u.clave || '').slice(0, -(un.length + 1)) : c,
        (u.clave || '').split('_')[0]);
      const _valores = u.valores || {};
      return `
      ${filaUnidad({ geo_id: u.geo_id, nivel: 5, nombre: u.nombre,
                     contexto: u.contexto, ganador: '', pct_ganador: 0,
                     participacion: _valores.participacion,
                     pct_perdido: _valores.pct_perdido,
                     margen: _valores.margen }, _camp)}
      <div class="bs-hallazgo" data-ir="${esc(u.geo_id)}">${esc(u.explicacion)}</div>
    `;}).join('')}`;
}

/* ── actas con el mismo resultado ────────────────────────────────
   Al voto y en proporción son preguntas distintas con respuestas distintas:
   idénticas al voto no hay ninguna, pero redondeando al punto porcentual
   salen cinco parejas. La tolerancia cambia la respuesta, así que se dice
   cuál se usó -- quien pregunta no la eligió.
   ─────────────────────────────────────────────────────────────── */
async function pintarSemejanza(porcentual) {
  cuerpo.innerHTML = `<div class="bs-cargando">Comparando el reparto de cada acta…</div>`;
  let d;
  try {
    const e = eleccionActual() || 'PA2024';
    const r = await fetch(`api/semejanza.php?eleccion=${encodeURIComponent(e)}`);
    d = await r.json();
  } catch { d = null; }
  if (!d || !d.ok) {
    cuerpo.innerHTML = `<div class="bs-vacio"><p>No se pudo comparar.</p></div>`;
    return;
  }

  // sin porcentajes de por medio, la respuesta es que no hay ninguna
  if (!porcentual) {
    recordar(ultima, 0);
    cuerpo.innerHTML = `
      <div class="bs-vacio respuesta">
        <h4>Ninguna acta repite el resultado de otra</h4>
        <p>Se compararon las <b>${fmt(d.comparadas)}</b> mesas por su reparto
           exacto de votos. No hay dos iguales.</p>
        <p class="fino">Es lo esperable: con cientos de votos entre nueve
           candidaturas, que dos coincidieran al voto sería más raro que
           cualquiera de las anomalías que sí aparecen.</p>
        ${d.total_grupos ? `<p>Redondeando al punto porcentual sí hay
           <b>${d.total_grupos}</b> parejas.
           <button data-semej-pct>Verlas</button></p>` : ''}
      </div>`;
    return;
  }
  pintarParejas(d);
}

function pintarParejas(d) {
  // Mismo caso que el modo comportamiento: esta funcion pinta la respuesta
  // de un fetch propio (semejanza.php), fuera del punto donde el flujo
  // principal registra el historial -- sin esto, "actas iguales" nunca
  // quedaba guardado pese a dar una respuesta real.
  recordar(ultima, d.total_grupos || 0);
  if (!d.total_grupos) {
    cuerpo.innerHTML = `
      <div class="bs-vacio respuesta">
        <h4>Ninguna acta coincide con otra en porcentaje</h4>
        <p>Se compararon <b>${fmt(d.comparadas)}</b> mesas redondeando cada
           candidatura al punto porcentual. No hay dos con el mismo reparto.</p>
      </div>`;
    return;
  }
  const nombres = (estado.grupos || []).map(g => g.nombre);
  cuerpo.innerHTML = `
    <div class="bs-vacio respuesta" style="padding-bottom:6px">
      <h4>${d.total_grupos} parejas con el mismo reparto porcentual</h4>
      <p>De <b>${fmt(d.comparadas)}</b> mesas, redondeando cada candidatura al
         punto entero. <b>Al voto exacto no coincide ninguna.</b></p>
    </div>
    ${d.grupos.map(g => `
      <div class="bs-pareja">
        <div class="bs-pareja-rep">${g.reparto.slice(0, 6).map((x, i) =>
          `<span>${esc(nombres[i] || '')} ${Math.round(x)}%</span>`).join('')}</div>
        ${g.unidades.map(u => `
          <div class="bs-fila" data-ir="${esc(u.geo_id)}">
            <span class="bs-niv">Mesa</span>
            <div class="bs-txt">
              <div class="n">${esc(u.nombre)}</div>
              <div class="c">${esc(u.contexto)}</div>
            </div>
            <div class="bs-val"><div class="a">${fmt(u.validos)}</div>
              <div class="b">válidos</div></div>
            <button class="bs-mas" data-add="${esc(u.geo_id)}"
                    title="Añadir a la selección">+</button>
          </div>`).join('')}
      </div>`).join('')}`;

  ultimos = d.grupos.flatMap(g => g.unidades.map(u => ({
    geo_id: u.geo_id, nivel: 5, nombre: u.nombre, contexto: u.contexto,
    ganador: '', participacion: 0, validos: u.validos, vec: u.vec,
  })));
}

/* ── búsqueda desde la cabecera (teléfono) ───────────────────────
   En un teléfono, abrir un modal a pantalla completa para escribir dos
   palabras es un paso de más: el campo vive en la cabecera y los resultados
   se muestran en el panel de siempre, ya abierto.
   ─────────────────────────────────────────────────────────────── */
export function montarMovil() {
  const form = document.getElementById('bsMovil');
  const campo = document.getElementById('bsMovilInput');
  if (!form || !campo) return;

  form.addEventListener('submit', e => {
    e.preventDefault();
    const q = campo.value.trim();
    if (!q) return;
    campo.blur();                  // baja el teclado para ver el resultado
    abrir();                       // el panel de resultados, sin caja de texto
    const entrada = document.getElementById('bsInput');
    if (entrada) entrada.value = q;
    const lee = document.getElementById('bsLee');
    if (lee) lee.textContent = q;
    consultar(q);
  });
}

/* ── qué se entendió, en una frase ────────────────────────────────
   Los chips resumen bien pero no explican: "gano R.M." es correcto y aun
   así no dice que R.M. es el partido de Mulino ni que se va a ordenar por
   margen. Se redacta en prosa, se muestra la primera línea y el resto se
   despliega -- explicar no debe costar media pantalla.
   ─────────────────────────────────────────────────────────────── */
const NOMBRE_NIV = {1: 'provincias', 2: 'distritos', 3: 'corregimientos',
                    4: 'centros de votación', 5: 'actas'};

const CONCEPTOS_TXT = {
  'margen|asc': 'de las más reñidas a las más holgadas',
  'margen|desc': 'de las más holgadas a las más reñidas',
  'participacion|asc': 'de menor a mayor participación',
  'participacion|desc': 'de mayor a menor participación',
  'pct_perdido|desc': 'de más a menos nulos y blancos',
  'pct_perdido|asc': 'de menos a más nulos y blancos',
  // "pct ganador" es el nombre de una columna, no algo que se pueda leer
  'pct_ganador|desc': 'de mayor a menor ventaja del ganador',
  'pct_ganador|asc': 'de menor a mayor ventaja del ganador',
  'votantes|desc': 'de más a menos votantes',
  'votantes|asc': 'de menos a más votantes',
  'padron|desc': 'de mayor a menor padrón',
  'padron|asc': 'de menor a mayor padrón',
  'validos|desc': 'de más a menos votos válidos',
  'validos|asc': 'de menos a más votos válidos',
  'nulos|desc': 'de más a menos nulos',
  'blancos|desc': 'de más a menos votos en blanco',
  'votos_ganador|desc': 'de más a menos votos del ganador',
};

function explicar(d) {
  const p = d.pistas || {}, partes = [];
  const niv = (p.niveles || [])[0];

  partes.push(`Busco ${NOMBRE_NIV[niv] || 'unidades'}${
    p.ambito ? ` de ${p.ambito.nombre}` : ' de todo el país'}`);

  if (p.tipo) partes.push(`en centros de tipo ${p.tipo}`);
  if (p.circuito) partes.push(`del circuito ${p.circuito}`);

  (p.condiciones || []).forEach((c, i) => {
    partes.push((i ? (c.union ? 'o ' : 'y ') : '') + 'donde ' + c.texto);
  });

  const o = d.orden || (p.concepto ? p.concepto : null);
  if (o) {
    const txt = CONCEPTOS_TXT[`${o[0]}|${o[1]}`];
    partes.push(txt ? `y las ordeno ${txt}`
                    : `y las ordeno por ${String(o[0]).replace(/_/g, ' ')}`);
  }
  if (d.agrupado_por) partes.push(`agrupadas por ${
    (NOMBRE_NIV[d.agrupado_por] || d.agrupado_por).replace(/s$/, '')}`);

  // Lo que NO se ve en los chips: por qué el filtro dice un nombre distinto
  // del que se escribió.
  const notas = [];
  if (p.alianza) notas.push(`<b>${esc(p.alianza.partido)}</b> se presentó a la
    presidencia dentro de la candidatura de <b>${esc(p.alianza.candidatura)}</b>,
    así que el filtro busca esa candidatura.`);

  return { frase: partes.join(' '), notas };
}

/* ── conversación ────────────────────────────────────────────────
   Cuando la pregunta admite dos lecturas, el panel deja de ser una lista y
   se convierte en un intercambio: tu frase arriba, la duda debajo y las dos
   salidas. La diferencia no es estética -- un formulario dice "rellena
   esto" y una conversación dice "no te he entendido del todo", que es lo
   que de verdad está pasando.
   ─────────────────────────────────────────────────────────────── */
function pintarConversacion(amb, niveles) {
  // la barra se pliega: mientras el sistema pregunta, el único sitio donde
  // actuar son las opciones
  caja.classList.add('conversando');
  const dos = amb && niveles;         // faltan las dos cosas

  cuerpo.innerHTML = `
    <div class="cv">
      <div class="cv-tuyo"><span>${esc(ultima)}</span></div>
      <div class="cv-mio">
        <div class="cv-av" aria-hidden="true">V</div>
        <div class="cv-txt">
          <p class="cv-q">${dos
            ? 'Necesito dos cosas para responderte bien.'
            : esc((amb && amb.pregunta) || '¿A qué nivel lo quieres ver?')}</p>
          <p class="cv-ayuda">${dos ? 'Elige una de cada fila'
            : amb ? 'Toca una para ver la lista completa'
            : 'Cambia mucho el resultado: una mesa puede tener 50% de nulos y su provincia el 3%'}</p>
          ${dos ? `<p class="cv-sub">${esc(amb.pregunta)}</p>` : ''}
          <div class="cv-ops" ${amb ? '' : 'hidden'}>
            ${(amb ? amb.opciones : []).map((o, i) => `
              <button class="cv-op" data-amb-op="${esc(o.accion)}"
                      data-op-idx="${i}">
                <span class="cv-op-t">
                  <i class="cv-mark" aria-hidden="true"></i>${esc(o.titulo)}
                </span>
                <span class="cv-op-d">${esc(o.detalle)}</span>
                <span class="cv-op-prev" data-prev="${i}">
                  <span class="cargando">buscando…</span>
                </span>
              </button>`).join('')}
          </div>
          ${niveles ? `
            ${dos ? '<p class="cv-sub">A qué nivel</p>' : ''}
            <div class="cv-niveles">
              ${niveles.map(n => `
                <button data-nivel="${n.nivel}">${esc(n.titulo)}
                  <span>${esc(n.cuantas)}</span></button>`).join('')}
            </div>` : ''}
        </div>
      </div>
    </div>`;

  // El anticipo llega despues: se pide en segundo plano para que la
  // pregunta aparezca al instante. Elegir viendo las dos primeras filas de
  // cada lectura es mucho mas facil que imaginarlas.
  if (amb) anticipar(amb);
}

async function anticipar(amb) {
  if (!amb || !amb.opciones) return;      // solo se preguntó el nivel
  const laConsulta = ultima;
  amb.opciones.forEach(async (o, i) => {
    let filas = [];
    try {
      const r = await fetch('api/buscar.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: laConsulta, limite: 2, accion: o.accion,
                               eleccion: eleccionActual() || undefined }),
      });
      const d = await r.json();
      filas = d.resultados || [];
      // El experto no devuelve filas por esta via: su listado vive en su
      // propio endpoint. Sin esto, la opcion que lleva al experto se
      // quedaba con el anticipo vacio -- justo la que mas necesita
      // explicarse, porque nadie sabe que va a salir.
      if (!filas.length && d.modo === 'comportamiento') {
        const ac = d.acotado || {};
        const p2 = new URLSearchParams({
          eleccion: eleccionActual() || 'PA2024', limite: '2' });
        if (ac.ambito) p2.set('ambito', ac.ambito);
        if (ac.agrupar) p2.set('agrupar', String(ac.agrupar));
        const r2 = await fetch(`api/experto.php?${p2}`);
        const d2 = await r2.json();
        filas = (d2.grupos || []).map(g => ({
          nombre: (g.donde || '').split(',').slice(-2, -1)[0]
                  || g.geo_id, coincidencias: g.n,
        })) || [];
      }
    } catch { filas = []; }

    // si el usuario ya eligio o cambio de consulta, esto ya no importa
    const hueco = cuerpo.querySelector(`[data-prev="${i}"]`);
    if (!hueco || laConsulta !== ultima) return;

    if (!filas.length) { hueco.remove(); return; }
    // la cifra que se enseña es la de ESA lectura: en "por votos" el
    // porcentaje no distingue nada, y al reves igual
    hueco.innerHTML = filas.map(f => `
      <span class="pv">
        <span class="pv-n">${esc(f.nombre)}</span>
        <span class="pv-v">${esc(cifraDe(f, o.accion))}</span>
      </span>`).join('') + '<span class="pv-mas">y más…</span>';
  });
}

/** La cifra que distingue a esa fila SEGÚN la lectura elegida. */
const CIFRA_DE = {
  ganador: f => f1(f.pct_ganador) + '%',
  mas_votantes: f => fmt(f.votantes),
  menos_votantes: f => fmt(f.votantes),
  participacion_alta: f => f1(f.participacion) + '%',
  participacion_baja: f => f1(f.participacion) + '%',
  perdida_votos: f => f1(f.pct_perdido) + '%',
  renido: f => f1(f.margen) + ' pts',
};

function cifraDe(f, accion) {
  if (f.coincidencias) return fmt(f.coincidencias) + ' mesas';
  const fn = CIFRA_DE[accion];
  if (fn) { try { return fn(f); } catch { /* sigue abajo */ } }
  if (f.votantes) return fmt(f.votantes);
  return '';
}

/**
 * Elegir una lectura: se marca, la otra se va, y la elegida da paso a su
 * lista.
 *
 * El medio segundo antes de consultar no es un adorno: sin él, marcar y
 * cambiar de pantalla ocurren a la vez y no queda claro qué se eligió. Se
 * confirma primero y se navega después.
 */
/* Las dos mitades de la duda se resuelven por separado. Cuando faltan
   ambas, elegir una no lanza nada: se marca y se espera a la otra --
   preguntar dos cosas y responder a la primera seria ignorar la segunda. */
let nivelElegido = null, lecturaElegida = null;

function elegirLectura(boton) {
  cuerpo.querySelectorAll('.cv-op').forEach(o => o.classList.remove('elegida'));
  boton.classList.add('elegida');
  lecturaElegida = boton.dataset.ambOp;
  quizaLanzar(boton);
}

function elegirNivel(boton) {
  cuerpo.querySelectorAll('[data-nivel]').forEach(b => b.classList.remove('on'));
  boton.classList.add('on');
  nivelElegido = +boton.dataset.nivel;
  quizaLanzar(boton);
}

/** ¿Ya está todo elegido? Entonces se cierra la conversación. */
function quizaLanzar(ultimoBoton) {
  const hayOps = cuerpo.querySelector('.cv-ops:not([hidden]) .cv-op');
  const hayNiv = cuerpo.querySelector('[data-nivel]');
  if (hayOps && !lecturaElegida) return;
  if (hayNiv && nivelElegido === null) return;

  // la no elegida se retira: hace visible qué se decidió
  cuerpo.querySelectorAll('.cv-op').forEach(o => {
    if (!o.classList.contains('elegida')) o.classList.add('descartada');
  });

  const rapido = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const accion = lecturaElegida, nivel = nivelElegido;
  lecturaElegida = null; nivelElegido = null;
  setTimeout(() => {
    caja.classList.remove('conversando');
    consultar(ultima, accion, undefined, undefined, undefined, nivel);
  }, rapido ? 0 : 520);
}

/**
 * Renderiza los diagramas Mermaid de la ayuda. Cada contenedor
 * [data-mermaid] trae su definicion como TEXTO PLANO dentro del propio
 * HTML; Mermaid la reemplaza por el SVG correspondiente.
 *
 * Se llama despues de insertar el HTML de la ayuda, nunca antes: Mermaid
 * necesita que el nodo ya este en el DOM para medir el texto y calcular el
 * tamaño del SVG.
 */
let _mermaidListo = false;

async function dibujarDiagramas() {
  if (!window.mermaid) return;      // el CDN pudo no cargar aun
  const nodos = document.querySelectorAll('[data-mermaid]');
  if (!nodos.length) return;
  // Mermaid arranca solo al cargar el script y busca ".mermaid" en el DOM
  // en ESE instante -- mucho antes de que el panel de ayuda exista. Sin
  // desactivar ese auto-arranque, la llamada manual de aqui abajo choca
  // con el, y el diagrama se queda como texto plano sin ningun error
  // visible. Se inicializa una sola vez, con el auto-arranque apagado.
  if (!_mermaidListo) {
    window.mermaid.initialize({ startOnLoad: false, theme: 'base' });
    _mermaidListo = true;
  }
  try {
    await window.mermaid.run({ nodes: nodos });
  } catch (e) {
    console.error('mermaid:', e);   // visible en consola para depurar
  }
}
