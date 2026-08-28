/* ============================================================
   Orquestador. Carga datos, monta las vistas y las repinta
   cuando el estado emite. Es el único que conoce el DOM raíz.
   ============================================================ */
import { CARGOS } from './nucleo/config.js';
import { cargarGeo, cargarArbol, cargarHijos } from './nucleo/datos.js';
import { estado, suscribir, cargarArbolEnEstado, agregarHijos, nodo, navegar } from './nucleo/estado.js';
import { debounce } from './nucleo/util.js';
import * as sidebar from './vistas/sidebar.js';
import * as mapa    from './vistas/mapa.js';
import * as bloom   from './vistas/bloom.js';
import * as drawer  from './vistas/drawer.js';
import * as tema    from './nucleo/tema.js';
import * as paneles from './nucleo/paneles.js';
import * as buscador from './vistas/buscador.js';
import * as conjunto from './vistas/conjunto.js';
import * as Conj      from './nucleo/conjunto.js';
import * as grafoConj from './nucleo/grafo_conjunto.js';

const $ = s => document.querySelector(s);

async function cambiarCargo(id) {
  const cargo = CARGOS.find(c => c.id === id) || CARGOS[0];
  let arbol;
  try {
    arbol = await cargarArbol(cargo.archivo);
  } catch (e) {
    $('#contenido').innerHTML =
      `<div class="vacio">No se encontró <b>data/arbol_${cargo.archivo}.json</b>.<br>
       Genéralo con <b>php php/build_arboles.php</b>.</div>`;
    return;
  }
  cargarArbolEnEstado(cargo.id, arbol);
}

async function iniciar() {
  // selector de cargo
  const sel = $('#selCargo');
  sel.innerHTML = CARGOS.map(c => `<option value="${c.id}">${c.etiqueta}</option>`).join('');
  sel.onchange = e => cambiarCargo(e.target.value);

  const [geo] = await Promise.all([cargarGeo(), cambiarCargo(CARGOS[0].id)]);

  tema.montar($('#btnTema'), () => { mapa.pintar(); bloom.pintar(); });
  sidebar.montar($('#sidebar'));
  mapa.montar($('#mapa'), geo);
  bloom.montar($('#bloom'));
  drawer.montar($('#drawer'), $('#scrim'));

  // Al cambiar la SELECCION habia que repintar tambien la barra lateral: sin
  // esto sus cifras se quedaban en las del pais aunque el panel de seleccion
  // ya mostrara las actas elegidas. Se agregaban tres mesas y arriba seguian
  // los 1,9 millones de votantes de Panama entero.
  Conj.suscribir(() => sidebar.pintar());

  suscribir(evento => {
    if (evento === 'marca') {          // resaltar sin abrir el detalle
      sidebar.pintar();
      bloom.pintar();
      return;
    }
    if (evento === 'seleccion') {
      drawer.pintar();
      sidebar.pintar();   // con una selección activa, las cifras siguen al nodo elegido
      return;
    }
    sidebar.pintar();
    mapa.pintar();
    bloom.pintar();
    if (evento === 'navegar' || evento === 'cargo') {
      drawer.cerrar();
      pedirHijos();
    }
  });

  // divisores y plegado del panel lateral; al cambiar el tamaño de un
  // panel el bloom debe remedir su contenedor
  paneles.montar(() => { bloom.reencuadrar(); mapa.encuadrar(); });
  buscador.montar();   // paleta de búsqueda semántica (Ctrl+K)
  buscador.montarMovil();   // el campo de la cabecera, solo visible en teléfono
  // La pagina de ayuda pasa la pregunta por la URL (?q=...) e incrusta
  // esta pagina en un iframe: al cargar, se abre el buscador YA con esa
  // consulta resuelta, mostrando el renderizador real -- no una copia.
  const _params = new URLSearchParams(location.search);
  const _q = _params.get('q');
  // Modo incrustado: la pagina de ayuda carga esta app dentro de un
  // iframe solo para mostrar el resultado de un ejemplo. Sin cabecera,
  // sin mapa, sin panel lateral -- unicamente el panel de resultados,
  // en modo lectura. La clase la lee el CSS para ocultar el resto del
  // chrome, y buscador.js la usa para quitar los botones de seleccion.
  if (_params.get('incrustado') === '1') document.body.classList.add('incrustado');
  if (_q) buscador.abrirCon(_q);
  conjunto.montar($('#sidebar'));   // panel del conjunto de trabajo
  Conj.suscribir(() => {
    // Cambiar la selección invalida el grafo que hubiera dibujado: sus nodos
    // son de un conjunto que ya no existe. Al reemplazar los resultados de
    // una búsqueda por otros, el grafo viejo se quedaba en pantalla como si
    // siguiera siendo el bueno.
    const enGrafo = estado.actual === grafoConj.RAIZ ||
                    grafoConj.esGrafoConjunto(estado.actual) ||
                    !!(nodo(estado.actual) || {}).metricas;
    if (enGrafo) {
      grafoConj.limpiar();
      navegar('PA');
    }
    mapa.pintar();
    bloom.pintar();     // el mensaje de "N unidades seleccionadas" se actualiza
    // No se navega al conjunto por añadir: la selección se arma y luego se
    // elige cómo verla. Dibujar sin que nadie lo pida daba una vista a
    // medias que no se entendía.
  });

  addEventListener('resize', debounce(() => bloom.reencuadrar(), 250));

  /* ── pantalla completa de un panel ──────────────────────────────
     Solo uno a la vez. El bloom mide su contenedor para dimensionar
     el SVG, así que hay que repintarlo DESPUÉS de que el navegador
     aplique el nuevo tamaño: de ahí el requestAnimationFrame doble.
     ─────────────────────────────────────────────────────────────── */
  document.addEventListener('vl-max', e => alternarMax(e.detail));
  // al abrir una vista guardada de otro cargo, el bloom pide el cambio
  document.addEventListener('vl-cargo', e => {
    sel.value = e.detail;
    cambiarCargo(e.detail);
  });
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && document.body.className.includes('max-')) alternarMax(null);
  });

  sidebar.pintar(); mapa.pintar(); bloom.pintar();
}

/* ── pantalla completa ──────────────────────────────────────────
   Se hace con CSS, no con la API nativa: esta última muestra el aviso
   "para salir pulsa Esc" del navegador, que confunde justo cuando
   acabas de maximizar.

   El truco para que funcione siempre: al maximizar, el panel se MUEVE
   como hijo directo de <body>. Un position:fixed deja de anclarse al
   viewport si cualquier ancestro tiene transform, filter o will-change,
   y ahí es donde fallaba antes. Al restaurar vuelve a su sitio exacto.
   ─────────────────────────────────────────────────────────────── */
const panelDe = cual => document.querySelector(cual === 'bloom' ? '.bloom-wrap' : '.mapa-wrap');
const sitios = new Map();

function sacar(el) {
  if (sitios.has(el)) return;
  sitios.set(el, { padre: el.parentNode, siguiente: el.nextSibling });
  document.body.appendChild(el);
}
function devolver(el) {
  const s = sitios.get(el);
  if (!s) return;
  s.padre.insertBefore(el, s.siguiente);
  sitios.delete(el);
}

function alternarMax(cual) {
  const activo = document.body.classList.contains('max-bloom') ? 'bloom'
    : document.body.classList.contains('max-mapa') ? 'mapa' : null;

  if (activo) {
    document.body.classList.remove('max-' + activo);
    devolver(panelDe(activo));
  }
  if (cual && cual !== activo) {
    const el = panelDe(cual);
    if (el) { sacar(el); document.body.classList.add('max-' + cual); }
  }
  aplicarMax();
}

/** Recoloca botones y repinta el panel con su nuevo tamaño. */
function aplicarMax() {
  document.querySelectorAll('.nodo-menu, .tt').forEach(e => e.remove());
  marcarBotonesMax();
  void document.body.offsetHeight;   // fuerza el layout antes de medir
  // reencuadrar() re-ancla el bloom: recalcula el factor de escala con
  // el tamaño nuevo del panel, que es lo que hace que llene la pantalla
  bloom.reencuadrar();
  mapa.encuadrar();
}

/** Los botones alternan entre maximizar (⛶) y restaurar (⤡). */
function marcarBotonesMax() {
  const par = [['#zfit', 'max-mapa'], ['#btnMaxBloom', 'max-bloom']];
  par.forEach(([sel, clase]) => {
    const b = document.querySelector(sel);
    if (!b) return;
    const on = document.body.classList.contains(clase);
    b.textContent = on ? '⤡' : '⛶';
    b.title = on ? 'Salir de pantalla completa (Esc)' : 'Pantalla completa';
    b.setAttribute('aria-label', b.title);
  });
}

/** Si el nodo actual no tiene hijos cargados, los pide al API. */
async function pedirHijos() {
  const n = nodo(estado.actual);
  if (!n || n.nivel === 0 || n.hijos.length) return;
  const filas = await cargarHijos(estado.cargo, n.id);
  if (filas.length) agregarHijos(n.id, filas);
}

iniciar().catch(e => {
  document.body.innerHTML = `<div class="vacio">Error al iniciar: ${e.message}</div>`;
  console.error(e);
});
