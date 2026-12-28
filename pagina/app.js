'use strict';{
const $ = i => document.getElementById(i), E = x => String(x ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const LUGARES = ['Zinacantepec', 'Toluca Centro', 'Metepec', 'Lerma', 'Santa Fe', 'Vasco de Quiroga', 'Observatorio', 'Viaducto'];
let yo = null, vista = 'caseta', ini = { estaciones: [], empresas: [] }, pos = null, posError = '', manual = null, ocupado = false;
let ent, res = null, datos = {}, flujo = null, bucle = 0;
try { yo = JSON.parse(localStorage.getItem('sesion')); } catch { /* sin sesión guardada */ }

// ---------- Servidor ----------
async function api(f, d = {}) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 45000);
  let j;
  try {
    const r = await fetch(window.SERVIDOR, { method: 'POST', body: JSON.stringify({ f, t: yo && yo.t, d: { hora: new Date().toLocaleString('sv-SE'), ...d } }), signal: c.signal });
    j = await r.json();
  } catch { throw Error('Sin conexión con el sistema. Revisa los datos del celular e intenta de nuevo.'); } finally { clearTimeout(t); }
  if (j.ok) return j.r;
  if (j.e === 'SESION') { fuera(); throw Error('Tu sesión terminó. Entra de nuevo.'); }
  if (j.e === 'CAMBIAR') { yo.cambiar = true; pintar(); throw Error('Primero cambia tu PIN.'); }
  throw Error(j.e);
}
function fuera() { yo = null; localStorage.removeItem('sesion'); apagar(); datos = {}; pintar(); }
let tAviso;
function aviso(m) { $('aviso').textContent = m; clearTimeout(tAviso); if (m) tAviso = setTimeout(() => { $('aviso').textContent = ''; }, 6000); }
async function hacer(f) {
  if (ocupado) return;
  ocupado = true; document.body.setAttribute('aria-busy', 'true'); aviso('Un momento…');
  try { await f(); if ($('aviso').textContent === 'Un momento…') aviso(''); } catch (e) { aviso(e.message); }
  ocupado = false; document.body.removeAttribute('aria-busy');
}

// ---------- Ubicación ----------
function metros(a, b, c, d) { const r = Math.PI / 180, x = Math.sin((c - a) * r / 2), y = Math.sin((d - b) * r / 2); return 12742000 * Math.asin(Math.sqrt(x * x + Math.cos(a * r) * Math.cos(c * r) * y * y)); }
const fresca = () => pos && Date.now() - pos.t < 180000 ? pos : null;
function loc() { if (manual && Date.now() - manual.t > 18e5) manual = null; return { ...(fresca() || {}), manual: manual ? manual.e : '' }; }
// Solo para mostrarla: el servidor vuelve a calcular la estación.
function estacion() {
  const l = loc();
  if (l.manual) return l.manual;
  if (!l.lat || !(l.acc <= 200)) return '';
  const c = ini.estaciones.filter(e => e.lat).map(e => ({ e: e.estacion, r: +e.radio || 300, d: metros(l.lat, l.lon, +e.lat, +e.lon) })).sort((a, b) => a.d - b.d);
  return !c.length ? '' : c[0].d <= c[0].r ? c[0].e : c.length < 7 ? '' : 'Viaducto';
}
if (navigator.geolocation) navigator.geolocation.watchPosition(p => { pos = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: Date.now() }; posError = ''; cabeza(); }, e => { posError = e.code === 1 ? 'El celular no da permiso de ubicación' : 'Sin señal de GPS'; cabeza(); }, { enableHighAccuracy: true, maximumAge: 15000 });
setInterval(() => cabeza(), 30000);

// ---------- Cámara ----------
const lienzo = document.createElement('canvas'), g2 = lienzo.getContext('2d', { willReadFrequently: true });
function apagar() { cancelAnimationFrame(bucle); if (flujo) flujo.getTracks().forEach(t => t.stop()); flujo = null; }
async function camara() {
  const caja = $('cam'); if (!caja) return;
  try {
    apagar();
    const f = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false });
    if (!$('cam')) return f.getTracks().forEach(t => t.stop());
    flujo = f;
    const v = document.createElement('video'); v.muted = true; v.setAttribute('playsinline', ''); v.srcObject = f;
    $('cam').innerHTML = '<i></i>'; $('cam').prepend(v); await v.play();
    const pista = f.getVideoTracks()[0];
    if (pista.getCapabilities && pista.getCapabilities().torch) { $('cam').insertAdjacentHTML('beforeend', '<button data-a="luz">Luz</button>'); }
    let ultimo = 0;
    const ver = t => {
      if (flujo !== f) return;
      bucle = requestAnimationFrame(ver);
      if (t - ultimo < 120 || ocupado || !v.videoWidth) return;
      ultimo = t;
      const l = Math.min(v.videoWidth, v.videoHeight), n = Math.min(l, 640);
      lienzo.width = lienzo.height = n;
      g2.drawImage(v, (v.videoWidth - l) / 2, (v.videoHeight - l) / 2, l, l, 0, 0, n, n);
      const q = jsQR(g2.getImageData(0, 0, n, n).data, n, n, { inversionAttempts: 'dontInvert' });
      if (q && q.data) leido(q.data);
    };
    bucle = requestAnimationFrame(ver);
  } catch (e) {
    if ($('cam')) $('cam').outerHTML = `<div class="msg no" id="cam-no"><b>No se puede usar la cámara</b>${e.name === 'NotAllowedError' ? 'Da permiso de cámara a esta página en los ajustes del navegador y vuelve a abrirla.' : 'Cierra otras aplicaciones que la usen y vuelve a intentar.'}</div>`;
  }
}
const leido = q => hacer(async () => {
  if (!estacion()) throw Error('Primero elige la estación.');
  if (navigator.vibrate) navigator.vibrate(80);
  apagar();
  try { res = await api('escanear', { q, loc: loc() }); } catch (e) { if (e.message === 'ESTACION') { pos = null; pintar(); throw Error('El GPS no alcanza a ubicar la estación. Elígela en la lista.'); } if (yo) camara(); throw e; }
  if (res.tipo === 'folio') { ent.folio = res.folio; ent.sinQR = false; res = null; }
  else if (res.tipo === 'persona') (res.folios || []).forEach(f => { if (!ent.folios.some(x => x.id === f.id)) ent.folios.push(f); });
  pintar();
});

// ---------- Pantallas ----------
const nueva = () => { ent = { idem: crypto.randomUUID(), gente: [], folio: null, folios: [], motivo: '', sinQR: false, pide: false }; res = null; };
nueva();
const foto = f => f ? `<img class="foto" src="${E(f)}" alt="Foto de la persona">` : '<div class="foto">Sin foto. Revisa su credencial</div>';
const b = (a, t, c = '', x = '') => `<button class="${c}" data-a="${a}" data-x="${E(x)}">${t}</button>`;
const op = (l, s) => l.map(x => `<option${x === s ? ' selected' : ''}>${E(x)}</option>`).join('');
const hm = f => E((f || '').slice(11, 16)), dia = f => f ? E(f.slice(8, 10) + '/' + f.slice(5, 7) + ' ' + f.slice(11, 16)) : '';
function cabeza() {
  if (!yo || yo.cambiar) { $('cab').innerHTML = ''; return; }
  const e = estacion(), h = `<div><b>${E(e || 'Falta la estación')}</b><span class="s">${manual ? 'Elegida a mano' : e ? 'Por GPS, precisión de ' + Math.round(pos.acc) + ' m' : E(posError || (fresca() ? 'El GPS no la reconoce' : 'Buscando el GPS…'))}</span></div>${b('lugar', 'Cambiar')}`;
  if ($('cab').innerHTML !== h && !$('elige')) $('cab').innerHTML = h;
}
const SECC = { caseta: 'Escanear', dentro: 'Dentro', personal: 'Personal', averias: 'Averías', mov: 'Movimientos', ajustes: 'Ajustes' };
const mias = () => !yo ? [] : ['caseta', 'dentro', ...(['mda', 'lider'].includes(yo.rol) ? ['personal', 'averias', 'mov'] : []), 'ajustes'];
function pintar() {
  cabeza();
  if (!yo || yo.cambiar) {
    $('nav').innerHTML = ''; apagar();
    $('m').innerHTML = !window.SERVIDOR ? '<h1>Falta instalar</h1><p>Esta página todavía no está conectada con su base de datos. Sigue la guía de instalación.</p>'
      : !yo ? `<h1>Control de accesos QR</h1><form data-f="entrar"><label>Usuario<input name="usuario" autocomplete="username" autocapitalize="none" required></label><label>PIN<input name="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="6" required></label><button class="go an">Entrar</button></form>`
        : `<h1>Elige tu PIN</h1><p>Son 6 dígitos que solo tú conoces.</p><form data-f="pin"><label>PIN nuevo<input name="pin" type="password" inputmode="numeric" autocomplete="new-password" pattern="[0-9]{6}" maxlength="6" required></label><label>Repítelo<input name="pin2" type="password" inputmode="numeric" autocomplete="new-password" maxlength="6" required></label><button class="go an">Guardar</button></form>`;
    return;
  }
  $('nav').innerHTML = mias().map(k => `<button data-a="ir" data-x="${k}"${k === vista ? ' aria-current="page"' : ''}>${SECC[k]}</button>`).join('');
  if (vista !== 'caseta') apagar();
  $('m').innerHTML = V[vista]();
  if ($('cam')) camara(); else apagar();
}
const V = {
  caseta() {
    if (res && res.fin) return `<div class="msg si"><b>${E(res.a)}</b>${E(res.b)}</div>${b('seguir', 'Escanear otro QR', 'go an')}`;
    if (res && res.tipo === 'no') return `<div class="msg no"><b>${E(res.a)}</b>${res.p ? E(res.p.nombre) + '<br>' : ''}${E(res.b)}</div>${res.foto ? foto(res.foto) : ''}
      ${/^El folio .* es de /.test(res.b) ? '<p>Si solo va de paso, puede entrar con su QR personal. No contará como llegada a la avería.</p>' + b('traslado', 'Entra solo como traslado', 'an') : '<p>Solo el CCO puede autorizar este acceso.</p>' + b('cco', 'El CCO dio permiso', 'an')}${b('volver', ent.gente.length ? 'Volver a la entrada' : 'Escanear otro QR', 'go an')}`;
    if (res && res.tipo === 'cco') return `<h2>Entrada con permiso del CCO</h2><form data-f="cco"><label>Nombre completo<input name="nombre" required maxlength="120" value="${E(res.p && res.p.nombre)}"${res.p ? ' readonly' : ''}></label><label>Empresa<input name="empresa" required maxlength="80" value="${E(res.p && res.p.empresa)}"${res.p ? ' readonly' : ''}></label><label>¿Quién del CCO dio el permiso?<input name="cco" required maxlength="120"></label><button class="go an">Agregar</button></form>${b('volver', 'Cancelar', 'an')}`;
    if (res && res.tipo === 'persona') {
      const p = res.p, cab = `<div class="per">${foto(res.foto)}<div><b style="font-size:22px;line-height:1.2;display:block">${E(p.nombre)}</b>${E(p.empresa)}<br><span class="s">Empleado ${E(p.num)}<br>${E(p.modalidad)}</span></div></div>`;
      if (res.dentro) return cab + `<div class="msg"><b>Está dentro</b>Entró en ${E(res.dentro.estacion)} el ${dia(res.dentro.fecha)}</div>${ent.folio ? b('si', 'Viene a la avería ' + E(ent.folio.folio), 'go an') : b('salir', 'Registrar salida', 'go an') + res.folios.map(f => b('atiende', 'Viene a la avería ' + E(f.folio), 'an', f.id)).join('') + b('olvido', 'Va entrando: no registró su salida anterior', 'an')}${b('noes', 'No es la persona de la foto', 'an')}${b('volver', 'Cancelar', 'an')}`;
      return cab + '<h2>¿Es la persona de la foto?</h2>' + b('si', 'Sí, continuar', 'go an') + b('noes', 'No es la persona', 'rojo an') + b('volver', 'Cancelar', 'an');
    }
    const f = ent.folio, g = ent.gente;
    if (g.length && !ent.mas) {
      const falta = !f && !ent.motivo && (ent.folios.length || ent.pide);
      return `<h2>Entrada en ${E(estacion())}</h2>${f ? `<div class="msg"><b>Avería ${E(f.folio)}</b>${E(f.descripcion)}</div>` : ''}<ul>${g.map((x, i) => `<li><div><b>${E(x.nombre)}</b><br><span class="s">${E(x.empresa)}${x.cco ? '. Permiso del CCO: ' + E(x.cco) : ''}</span></div>${b('quitar', 'Quitar', '', i)}</li>`).join('')}</ul>
        ${falta ? `<h2>¿A qué ${g.length > 1 ? 'vienen' : 'viene'}?</h2><p>Hay averías abiertas en esta estación. Pregunta antes de dejar pasar.</p>${ent.folios.map(x => b('folio', `Avería ${E(x.folio)}: ${E(x.descripcion)}`, 'an', x.id)).join('')}${b('motivo', 'Otra actividad', 'an', 'Otra actividad')}${b('motivo', 'Traslado a otra estación', 'an', 'Traslado a otra estación')}` : (ent.motivo ? `<p>Motivo: ${E(ent.motivo)}</p>` : '') + b('registrar', 'Registrar entrada', 'go an')}
        ${b('mas', 'Agregar otra persona', 'an')}${b('seguir', 'Cancelar', 'an')}`;
    }
    if (!estacion()) return `<h2>¿En qué estación estás?</h2><p>El GPS todavía no la reconoce. Quedará anotado que la elegiste tú.</p>${LUGARES.map(x => b('est', E(x), 'an', x)).join('')}`;
    return `${f ? `<div class="msg"><b>Avería ${E(f.folio)}</b>Ahora escanea el QR personal de cada quien.</div>` : `<p>${ent.motivo ? 'Solo traslado. Escanea su QR personal.' : 'Apunta al QR de la avería o al QR personal.'}</p>`}<div id="cam"></div>${b('cco', 'No tiene QR y el CCO dio permiso', 'an')}${f || g.length || ent.motivo ? b(g.length ? 'volver' : 'seguir', g.length ? 'Volver a la entrada' : 'Cancelar', 'an') : ''}`;
  },
  dentro() {
    if (!datos.dentro) { cargar('dentro', 'dentro'); return '<p>Cargando…</p>'; }
    return `<h2>${datos.dentro.length === 1 ? '1 persona dentro' : datos.dentro.length + ' personas dentro'}</h2><p class="s">Usa «Salida» solo si la persona no trae su QR. Quedará anotado.</p><ul>${datos.dentro.map(x => `<li><div><b>${E(x.nombre)}</b><br><span class="s">${E(x.empresa)}. Entró en ${E(x.estacion)} el ${dia(x.fecha)}${x.folio ? '. Avería ' + E(x.folio) : ''}</span></div>${b('salirde', 'Salida', '', x.persona)}</li>`).join('') || '<li>No hay nadie dentro.</li>'}</ul>${b('recargar', 'Actualizar', 'an')}`;
  },
  personal() {
    const r = datos.rev, emp = ini.empresas.map(e => e.empresa);
    if (r) {
      const n = (t, l) => `<li><div><b>${l.length} ${t}</b>${l.length ? `<details><summary>Ver nombres</summary>${l.map(E).join('<br>')}</details>` : ''}</div></li>`;
      const act = (datos.personal || []).filter(p => p.estado === 'Activo' && p.empresa === datos.empresa).length, mucho = r.bajas.length > 5 && r.bajas.length > act / 5;
      return `<h2>Revisión de ${E(datos.archivo)}</h2><p>${r.total} personas en el archivo. Todavía no se guarda nada.</p>${r.errores.length ? `<div class="msg no"><b>${r.errores.length === 1 ? 'Hay 1 renglón con error' : 'Hay ' + r.errores.length + ' renglones con error'}</b>Corrígelos en el Excel y vuelve a subirlo.</div><ul>${r.errores.map(e => `<li><div><b>Renglón ${e.renglon}${e.nombre ? ', ' + E(e.nombre) : ''}</b><br>${E(e.e.join('; '))}</div></li>`).join('')}</ul>`
        : `<ul>${n('altas', r.altas)}${n('cambios', r.cambios)}${n('reingresos con QR nuevo', r.reingresos)}${n('bajas', r.bajas)}</ul>${mucho ? `<div class="msg no"><b>Se darían de baja ${r.bajas.length} de ${act} personas</b>Revisa que el archivo traiga el listado completo.</div>` : ''}${r.altas.length + r.cambios.length + r.reingresos.length + r.bajas.length ? b('confirmar', 'Confirmar y guardar', 'go an') : '<p>El listado ya está al día.</p>'}`}${b('cancelarev', 'Cancelar', 'an')}`;
    }
    if (!datos.personal) { cargar('personal', 'personal'); return '<p>Cargando…</p>'; }
    const act = datos.personal.filter(p => p.estado === 'Activo');
    return `<h2>Subir listado del proveedor</h2><form data-f="lista"><label>Empresa<select name="empresa">${op(emp)}</select></label><label class="r"><input type="radio" name="modo" value="completo" checked><span>Listado completo. Quien no venga en el archivo queda dado de baja.</span></label><label class="r"><input type="radio" name="modo" value="parcial"><span>Solo altas y cambios. No da de baja a nadie.</span></label><label>Archivo de Excel (.xlsx)<input type="file" name="archivo" accept=".xlsx" required></label><button class="go">Revisar archivo</button> <a class="btn" href="plantilla-personal.xlsx" download>Descargar plantilla</a></form>
      <h2>Subir fotos</h2><p>Cada foto se llama igual que el número de empleado, por ejemplo HR-1001.jpg.</p><form data-f="fotos"><label>Empresa<select name="empresa">${op(emp)}</select></label><label>Fotos<input type="file" name="fotos" accept="image/*" multiple required></label><button>Subir fotos</button></form>${datos.fotos ? `<div class="msg">${datos.fotos}</div>` : ''}
      <h2>Personal: ${act.length} activos</h2><p class="s">${act.filter(p => !p.foto).length} sin foto</p><div class="fila"><label>Buscar por nombre o número<input id="busca" type="search"></label>${act.length ? b('imprime', 'Imprimir los QR') : ''}</div><ul id="gente">${genteHTML('')}</ul>`;
  },
  averias() {
    if (datos.qr) return `<h2>Avería ${E(datos.qr.folio)}</h2><p>${E(datos.qr.estacion)}. ${E(datos.qr.descripcion)}</p><img class="qr" alt="QR de la avería" src="${imagen(datos.qr.q)}">${b('bajaqr', 'Guardar imagen', 'go an')}${b('cierraqr', 'Volver', 'an')}`;
    if (!datos.folios) { cargar('folios', 'folios'); return '<p>Cargando…</p>'; }
    return `<div class="msg">Registro de prueba. Todavía no está conectado con la plataforma de averías de la Mesa de Ayuda.</div><h2>Registrar una avería</h2><form data-f="folio"><div class="fila"><label>Folio<input name="folio" required maxlength="40"></label><label>Área<select name="area">${op([...new Set(ini.empresas.flatMap(e => e.areas))])}</select></label><label>Estación<select name="estacion">${op(LUGARES)}</select></label></div><label>Descripción<input name="descripcion" required maxlength="500"></label><button class="go">Crear su QR</button></form>
      <h2>Averías</h2><ul>${datos.folios.map(f => `<li><div><b>${E(f.folio)}</b> ${E(f.estado)}<br><span class="s">${E(f.estacion)}. ${E(f.descripcion)}<br>${f.llegada ? 'Llegada: ' + dia(f.llegada) : 'Sin llegada'}</span></div>${f.estado === 'Abierto' ? b('verqr', 'QR', '', f.id) + b('cerrarf', 'Cerrar', '', f.id) : b('abrirf', 'Reabrir', '', f.id)}</li>`).join('') || '<li>No hay averías registradas.</li>'}</ul>`;
  },
  mov() {
    const hoy = new Date().toLocaleDateString('sv-SE');
    datos.r = datos.r || { de: hoy, a: hoy, tipo: 'Todos' };
    if (!datos.mov) { cargar('mov', 'movimientos', datos.r); return '<p>Cargando…</p>'; }
    const l = filtro();
    return `<h2>Movimientos</h2><form data-f="mov"><div class="fila"><label>Desde<input type="date" name="de" value="${E(datos.r.de)}" required></label><label>Hasta<input type="date" name="a" value="${E(datos.r.a)}" required></label><label>Mostrar<select name="tipo">${op(['Todos', 'Entrada', 'Atiende folio', 'Salida', 'Salida sin registrar', 'Negado', 'Baja de personal', 'QR nuevo'], datos.r.tipo)}</select></label><button class="go">Buscar</button></div></form><p class="s">${l.length} movimientos</p>${l.length ? b('csv', 'Descargar para Excel') : ''}
      <ul>${l.slice(0, 300).map(m => `<li><div><b class="${m.tipo === 'Negado' ? 'bad' : ''}">${E(m.tipo)}${m.nombre ? ': ' + E(m.nombre) : ''}</b><br><span class="s">${dia(m.fecha)}, ${E([m.estacion, m.fuente && m.fuente !== 'GPS' ? 'estación elegida por el guardia' : '', m.folio && 'avería ' + m.folio, m.motivo, m.permiso_cco && 'permiso del CCO: ' + m.permiso_cco, m.detalle, 'registró ' + m.usuario].filter(Boolean).join('. '))}</span></div></li>`).join('') || '<li>No hay movimientos en esas fechas.</li>'}</ul>${l.length > 300 ? '<p class="s">Se muestran 300. El archivo trae todos.</p>' : ''}`;
  },
  ajustes() {
    let h = `<h2>${E(yo.nombre)}</h2>${b('mipin', 'Cambiar mi PIN')} ${b('fuera', 'Cerrar sesión')}`;
    if (yo.rol !== 'lider') return h;
    if (!datos.usuarios) { cargar('usuarios', 'usuarios'); return h + '<p>Cargando…</p>'; }
    const R = { guardia: 'Guardia', supervisor: 'Supervisor de IF', mda: 'Mesa de Ayuda', lider: 'Líder de la MDA' };
    return h + `${datos.pin ? `<div class="msg"><b>PIN de ${E(datos.pin.usuario)}: ${E(datos.pin.pin)}</b>Entrégalo ahora, no se vuelve a mostrar. Lo cambia al entrar.</div>` : ''}<h2>Ubicación de las estaciones</h2><p>Párate en la caseta de cada estación y guarda su ubicación. Se hace una sola vez.</p><ul>${ini.estaciones.map(e => `<li><div><b>${E(e.estacion)}</b><br><span class="s">${e.lat ? 'Guardada' : 'Falta'}</span></div>${b('guardaest', e.lat ? 'Cambiar' : 'Guardar aquí', '', e.estacion)}</li>`).join('')}</ul>
      <h2>Usuarios</h2><ul>${datos.usuarios.map(x => `<li><div><b>${E(x.nombre)}</b><br><span class="s">${E(x.usuario)}, ${R[x.rol]}${x.activo === 'Sí' ? '' : ', desactivado'}</span></div>${b('repin', x.activo === 'Sí' ? 'PIN nuevo' : 'Activar', '', x.usuario)}${x.activo === 'Sí' && x.usuario !== yo.usuario ? b('apaga', 'Desactivar', '', x.usuario) : ''}</li>`).join('')}</ul><form data-f="usuario"><h2>Agregar usuario</h2><div class="fila"><label>Nombre<input name="nombre" required></label><label>Usuario<input name="usuario" autocapitalize="none" required></label><label>Rol<select name="rol">${Object.keys(R).map(k => `<option value="${k}">${R[k]}</option>`).join('')}</select></label></div><button class="go">Agregar</button></form>`;
  }
};
const filtro = () => datos.mov.filter(m => datos.r.tipo === 'Todos' || m.tipo === datos.r.tipo);
function genteHTML(q) {
  const l = datos.personal.filter(p => (p.nombre + ' ' + p.num).toLowerCase().includes(q.toLowerCase()));
  return l.slice(0, 200).map(p => `<li><div><b>${E(p.nombre)}</b><br><span class="s">${E(p.num)}, ${E(p.empresa)}. ${p.estado === 'Activo' ? E(p.modalidad) + (p.dias ? ' (' + E(p.dias) + ')' : '') + '. ' + E(p.estaciones) + '. Hasta ' + E(p.hasta) + (p.foto ? '' : '. <span class="bad">Sin foto</span>') : `<span class="bad">Baja el ${dia(p.baja)}</span>`}</span></div>${p.estado === 'Activo' ? b('imprime', 'QR', '', p.id) + b('baja', 'Baja', '', p.id) : ''}</li>`).join('') + (l.length > 200 ? '<li>Hay más. Escribe un nombre para encontrarlo.</li>' : '') || '<li>No hay personal que mostrar.</li>';
}
function cargar(k, f, d) { api(f, d).then(r => { datos[k] = r; pintar(); }, e => { aviso(e.message); if (yo) $('m').innerHTML = `<p>${E(e.message)}</p>${b('recargar', 'Intentar de nuevo', 'go an')}`; }); }

// ---------- QR, Excel y fotos ----------
function cuadro(q, px = 10) { const k = qrcode(0, 'M'); k.addData(q); k.make(); const n = k.getModuleCount(), c = document.createElement('canvas'), x = c.getContext('2d'); c.width = c.height = (n + 8) * px; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.width); x.fillStyle = '#000'; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (k.isDark(i, j)) x.fillRect((j + 4) * px, (i + 4) * px, px, px); return c; }
const imagen = q => cuadro(q).toDataURL();
function descargar(url, n) { const a = document.createElement('a'); a.href = url; a.download = n; document.body.append(a); a.click(); a.remove(); }
const plano = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
const COLS = { empresa: 'empresa', iddeempleado: 'num', nombrecompleto: 'nombre', area: 'area', modalidad: 'modalidad', dias: 'dias', horainicial: 'de', horafinal: 'a', estaciones: 'estaciones', vigentedesde: 'desde', vigentehasta: 'hasta' };
function celda(k, v) {
  if (v == null) return '';
  if (k === 'de' || k === 'a') {
    if (v instanceof Date) return v.toISOString().slice(11, 16);
    if (typeof v === 'number') { const m = Math.round(v % 1 * 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
    const m = /^\s*(\d{1,2}):(\d{2})/.exec(v); return m ? m[1].padStart(2, '0') + ':' + m[2] : String(v);
  }
  if (k === 'desde' || k === 'hasta') {
    if (typeof v === 'number') v = new Date(Math.round((v - 25569) * 864e5));
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(v); return m ? m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0') : String(v).trim();
  }
  return String(v).trim();
}
async function leerExcel(f) {
  let h;
  try { h = await readXlsxFile(f); } catch { throw Error('No se pudo leer el archivo. Guárdalo como .xlsx e intenta de nuevo.'); }
  if (h[0] && h[0].data) h = h[0].data;
  const i = h.findIndex(r => r.some(c => plano(c) === 'iddeempleado'));
  if (i < 0) throw Error('El archivo no tiene la columna «ID de empleado». Usa la plantilla.');
  const ks = h[i].map(c => COLS[plano(c)]), falta = Object.values(COLS).filter(k => !ks.includes(k));
  if (falta.length) throw Error('Faltan columnas de la plantilla: ' + Object.keys(COLS).filter(k => falta.includes(COLS[k])).join(', '));
  return h.slice(i + 1).map((r, j) => { const o = { renglon: i + j + 2 }; ks.forEach((k, c) => { if (k) o[k] = celda(k, r[c]); }); return o; }).filter(o => o.num || o.nombre);
}
async function reducir(f) {
  const m = await createImageBitmap(f), c = document.createElement('canvas'); c.width = 240; c.height = 300;
  const e = Math.max(240 / m.width, 300 / m.height), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 240, 300);
  // Recorta arriba, donde va la cara.
  x.drawImage(m, (240 - m.width * e) / 2, Math.min(0, (300 - m.height * e) / 4), m.width * e, m.height * e);
  for (let q = .85; q > .2; q -= .1) { const u = c.toDataURL('image/jpeg', q); if (u.length < 44000) return u; }
  throw Error('foto muy pesada');
}

// ---------- Acciones ----------
const fin = r => { nueva(); res = { fin: true, ...r }; datos.dentro = null; datos.folios = null; pintar(); };
const agregarPersona = p => { if (!ent.gente.some(x => p.id && x.id === p.id)) ent.gente.push(p); res = null; ent.mas = false; pintar(); };
// Las acciones que no tienen vuelta fácil piden un segundo toque.
function dosToques(el, t) { if (el.dataset.ok) return true; const v = el.textContent; el.dataset.ok = 1; el.textContent = t; el.classList.add('rojo'); setTimeout(() => { delete el.dataset.ok; el.textContent = v; el.classList.remove('rojo'); }, 5000); return false; }
const refresca = async (k, f, d) => { datos[k] = await api(f, d); pintar(); };
const A = {
  ir(x) { vista = x; ['dentro', 'mov', 'folios', 'personal', 'usuarios', 'pin', 'qr', 'rev', 'fotos'].forEach(k => { datos[k] = null; }); if (x === 'caseta' && res && res.fin) res = null; pintar(); },
  recargar() { A.ir(vista); },
  lugar() { $('cab').innerHTML = `<label style="flex:1;margin:0">Estación<select id="elige"><option value="">Usar el GPS</option>${op(LUGARES, manual && manual.e)}</select></label>${b('listolugar', 'Listo')}`; $('elige').focus(); },
  listolugar() { const e = $('elige').value; $('cab').innerHTML = ''; manual = e ? { e, t: Date.now() } : null; pintar(); },
  est(x) { manual = { e: x, t: Date.now() }; pintar(); },
  luz() { const p = flujo.getVideoTracks()[0]; p.applyConstraints({ advanced: [{ torch: !p.getSettings().torch }] }); },
  volver() { res = null; ent.mas = false; pintar(); }, seguir() { nueva(); pintar(); }, mas() { ent.mas = true; pintar(); },
  quitar(x) { ent.gente.splice(x, 1); if (!ent.gente.length) nueva(); pintar(); },
  traslado() { ent.motivo = 'Traslado a otra estación'; ent.folio = null; A.volver(); },
  cco() { res = { tipo: 'cco', p: res && res.p }; pintar(); },
  si() { agregarPersona(res.p); },
  atiende(x) { ent.folio = res.folios.find(f => f.id === x); ent.sinQR = true; agregarPersona(res.p); },
  folio(x) { ent.folio = ent.folios.find(f => f.id === x); ent.sinQR = true; pintar(); },
  motivo(x) { ent.motivo = x; pintar(); },
  noes: () => hacer(async () => { const r = await api('rechazar', { persona: res.p.id, loc: loc() }); res = { tipo: 'no', ...r, foto: '' }; pintar(); }),
  registrar: () => hacer(async () => {
    try { fin(await api('registrar', { idem: ent.idem, gente: ent.gente, folio: ent.folio && ent.folio.id, motivo: ent.motivo, sinQR: ent.sinQR, loc: loc() })); }
    catch (e) { if (/^Hay averías abiertas/.test(e.message)) { ent.pide = true; pintar(); } throw e; }
  }),
  salir: () => hacer(async () => fin(await api('salir', { persona: res.p.id, loc: loc() }))),
  olvido: () => hacer(async () => { const p = res.p; await api('salir', { persona: p.id, olvido: true, loc: loc() }); res = null; pintar(); aviso('Quedó anotado. Escanea otra vez su QR para la entrada.'); }),
  salirde(x, el) { if (!estacion()) return aviso('Primero elige la estación, en «Cambiar».'); if (dosToques(el, '¿Confirmar?')) hacer(async () => { const r = await api('salir', { persona: x, sinQR: true, loc: loc() }); await refresca('dentro', 'dentro'); aviso(r.a + ': ' + r.b); }); },
  confirmar: () => hacer(async () => { const r = await api('cargarLista', { ...datos.carga, confirmar: true, firma: datos.rev.firma }); datos.rev = null; await refresca('personal', 'personal'); aviso(`Listado guardado: ${r.altas.length + r.reingresos.length} altas, ${r.cambios.length} cambios y ${r.bajas.length} bajas.`); }),
  cancelarev() { datos.rev = null; pintar(); },
  baja(x, el) { if (dosToques(el, '¿Dar de baja?')) hacer(async () => { await api('cambiarPersona', { id: x, que: 'baja' }); await refresca('personal', 'personal'); aviso('Baja registrada. Su QR ya no funciona.'); }); },
  imprime: x => hacer(async () => {
    const ids = x ? [x] : datos.personal.filter(p => p.estado === 'Activo').map(p => p.id); let l = [];
    for (let i = 0; i < ids.length; i += 100) l = l.concat(await api('credenciales', { ids: ids.slice(i, i + 100) }));
    $('imp').innerHTML = l.map(p => `<div class="cred">${p.foto ? `<img src="${E(p.foto)}" alt="">` : '<div>Sin foto</div>'}<div><b>${E(p.nombre)}</b>${E(p.empresa)}<br>${E(p.num)}<br>Personal e intransferible</div><img class="q" src="${imagen(p.q)}" alt=""></div>`).join('');
    await Promise.all([...$('imp').querySelectorAll('img')].map(i => i.decode().catch(() => 0)));
    aviso(''); window.print();
  }),
  verqr(x) { datos.qr = datos.folios.find(f => f.id === x); pintar(); }, cierraqr() { datos.qr = null; pintar(); },
  bajaqr() { descargar(imagen(datos.qr.q), 'QR ' + datos.qr.folio.replace(/[\\/:*?"<>|]/g, '-') + '.png'); },
  cerrarf: x => hacer(async () => { await api('estadoFolio', { id: x }); await refresca('folios', 'folios'); }),
  abrirf: x => hacer(async () => { await api('estadoFolio', { id: x, abrir: true }); await refresca('folios', 'folios'); }),
  csv() {
    const c = ['fecha', 'tipo', 'nombre', 'empresa', 'folio', 'motivo', 'estacion', 'fuente', 'lat', 'lon', 'precision', 'permiso_cco', 'detalle', 'usuario', 'hora_celular', 'visita'], q = v => '"' + (/^[=+@\t-]/.test(v) && isNaN(v) ? "'" : '') + String(v ?? '').replace(/"/g, '""') + '"';
    descargar(URL.createObjectURL(new Blob(['\ufeff' + [c.join(','), ...filtro().map(m => c.map(k => q(m[k])).join(','))].join('\r\n')], { type: 'text/csv' })), `movimientos ${datos.r.de} a ${datos.r.a}.csv`);
  },
  mipin() { yo.cambiar = true; pintar(); }, fuera,
  guardaest: x => hacer(async () => { const p = fresca(); if (!p) throw Error('El GPS todavía no da la ubicación.'); await api('guardarEstacion', { estacion: x, ...p }); ini = await api('inicio'); pintar(); aviso('Ubicación de ' + x + ' guardada.'); }),
  repin: (x, el) => { if (dosToques(el, '¿Confirmar?')) hacer(async () => { const u = datos.usuarios.find(e => e.usuario === x); datos.pin = await api('guardarUsuario', { ...u, reponer: true }); if (x === yo.usuario) { const p = datos.pin; fuera(); return aviso('Tu PIN nuevo es ' + p.pin); } await refresca('usuarios', 'usuarios'); }); },
  apaga(x, el) { if (dosToques(el, '¿Confirmar?')) hacer(async () => { await api('apagarUsuario', { usuario: x }); await refresca('usuarios', 'usuarios'); }); }
};
const F = {
  async entrar(d) { yo = await api('entrar', d); localStorage.setItem('sesion', JSON.stringify(yo)); vista = 'caseta'; if (!yo.cambiar) ini = await api('inicio'); pintar(); },
  async pin(d) { if (d.pin !== d.pin2) throw Error('Los dos PIN no son iguales.'); await api('cambiarPin', { pin: d.pin }); yo.cambiar = false; localStorage.setItem('sesion', JSON.stringify(yo)); ini = await api('inicio'); pintar(); },
  async cco(d) { agregarPersona({ id: res.p && res.p.id, ...d }); },
  async lista(d) { datos.empresa = d.empresa; datos.archivo = d.archivo.name; datos.carga = { empresa: d.empresa, modo: d.modo, archivo: d.archivo.name, filas: await leerExcel(d.archivo) }; datos.rev = await api('cargarLista', datos.carga); pintar(); },
  async fotos(d, f) {
    const l = [...f.elements.fotos.files], no = []; let n = 0;
    for (const a of l) {
      aviso(`Subiendo foto ${n + no.length + 1} de ${l.length}…`);
      const num = a.name.replace(/\.[^.]+$/, '').trim();
      try { const r = await api('guardarFoto', { empresa: d.empresa, num, foto: await reducir(a) }); if (r.falta) no.push(a.name + ': ese número no está en el listado'); else n++; } catch (e) { no.push(a.name + ': ' + e.message); }
    }
    datos.fotos = `${n} fotos guardadas.${no.length ? '<br>' + no.map(E).join('<br>') : ''}`; aviso(''); await refresca('personal', 'personal');
  },
  async folio(d) { await api('nuevoFolio', d); await refresca('folios', 'folios'); A.verqr(datos.folios.find(f => f.folio === d.folio.trim().toUpperCase()).id); },
  async mov(d) { datos.r = d; await refresca('mov', 'movimientos', d); },
  async usuario(d) { datos.pin = await api('guardarUsuario', d); await refresca('usuarios', 'usuarios'); scrollTo(0, 0); }
};
document.addEventListener('click', e => { const el = e.target.closest('[data-a]'); if (el && !ocupado) A[el.dataset.a](el.dataset.x, el); });
document.addEventListener('submit', e => { e.preventDefault(); const f = e.target; hacer(() => F[f.dataset.f](Object.fromEntries(new FormData(f)), f)); });
document.addEventListener('input', e => { if (e.target.id === 'busca') $('gente').innerHTML = genteHTML(e.target.value); });
document.addEventListener('visibilitychange', () => { if (document.hidden) apagar(); else if ($('cam')) camara(); });
pintar();
if (yo && !yo.cambiar) api('inicio').then(r => { ini = r; pintar(); }, e => aviso(e.message));
}
