# Teleprompter — plan de desarrollo

Subproyecto 2 de **Desarrollo de sistemas para uso personal** (ver `../PROYECTO-GENERAL.md`).

## Objetivo
Un teleprompter personal que se usa desde el iPhone 14 Pro Max:
- para grabar videos (Reels, TikTok, YouTube) y para presentar;
- instalado como app desde Safari, igual que Gestión y Finanzas;
- con la misma identidad visual negro + turquesa;
- con un "atajo tipo extensión" en Safari para mandar al teleprompter cualquier texto de una página.

**Nombre de trabajo:** "Teleprompter" (se puede cambiar).
**Dirección prevista:** `samfalex.github.io/teleprompter`.

---

## Decisión clave: ¿cómo es la "extensión del navegador" en el iPhone?

| Opción | ¿Funciona en iPhone? | Requisitos | Decisión |
|---|---|---|---|
| **Marcador inteligente de Safari** (bookmarklet: un favorito que ejecuta código) | ✅ Sí, sin App Store | Ninguno | **Fase 4: vía principal** |
| **Atajo de iOS (app Atajos) en el menú Compartir** | ✅ Sí | Ninguno | **Fase 4: segunda vía** (funciona también desde otras apps: Notas, correo, PDF) |
| **Extensión real de Safari** (Safari Web Extension) | ✅ Sí, pero empaquetada en una app de iOS | Una Mac con Xcode + cuenta de desarrollador de Apple (US$99/año; sin pagar, caduca cada 7 días) | **Fase 7, opcional**: tu PC es Windows, así que solo si consigues una Mac |

Con el marcador y el atajo se logra lo mismo en la práctica: seleccionas texto en cualquier página y lo abres en el teleprompter. No hace falta Mac ni pagar a Apple.

---

## Fases

### Fase 0 — Base común del proyecto general (½ día)
- [x] Extraer el kit visual de Gestión y Finanzas a `gm-kit/` (`tokens.css`, `components.css`, íconos SVG). Ver `PROYECTO-GENERAL.md`.
  *Hecho: `gm-kit/` v1.0.0, más `generar_iconos.py` (íconos de app en SVG y PNG). Copia fija en `teleprompter/gm-kit/` e `inicio/gm-kit/`.*
- [ ] Crear el repo `SAMFALEX/teleprompter` y su script `actualizar.ps1` (el mismo flujo que Finanzas).
  *Carpeta y scripts listos (`crear-repo.ps1` una vez, luego `actualizar.ps1`). Falta ejecutarlo con tu aprobación.*
- [ ] Página de inicio `samfalex.github.io` (repo `SAMFALEX/SAMFALEX.github.io`) con una tarjeta por herramienta (Finanzas, Teleprompter y, en el futuro, Prompts).
  *Página lista en `inicio/` (con `crear-repo.ps1` y `actualizar.ps1`). Falta publicarla. Va sin manifest ni service worker, a propósito, para que cada herramienta se instale aparte con sus propios datos.*
- [x] Revisar que Finanzas no se vea afectada: su caché y sus datos tienen nombres propios.
  *Datos `misFinanzas.v1` ✔. Hallazgo: el `sw.js` de Finanzas borra **todas** las cachés menos la suya, incluida la del teleprompter. Arreglo para la sesión de Finanzas: filtrar por `gestion-finanzas-`. El teleprompter solo borra `teleprompter-*`.*

**Listo cuando:** existe el repo vacío publicado y la página de inicio enlaza las dos herramientas.

### Fase 1 — Teleprompter básico (MVP) (2–3 días)
- [x] Biblioteca de guiones: crear, editar, duplicar, borrar y buscar. Cada guion muestra cuántas palabras tiene y cuánto dura leerlo (a 130–150 palabras por minuto).
- [x] Editor simple: texto plano con saltos de párrafo y pegar desde el portapapeles.
- [x] Pantalla de lectura:
  - desplazamiento automático suave (`requestAnimationFrame`) con velocidad ajustable;
  - tamaño de letra, interlineado y márgenes ajustables;
  - línea guía turquesa a la altura de los ojos;
  - cuenta regresiva 3-2-1;
  - tocar la pantalla pausa o sigue; deslizar el dedo adelanta o retrocede;
  - mantener la pantalla encendida (Screen Wake Lock), con plan B si el iPhone no lo permite en modo app.
    *Plan B actual: un aviso con cómo poner el Bloqueo automático en "Nunca". El video invisible queda pendiente, por si en el iPhone hace falta.*
- [x] Ajustes guardados por guion (velocidad, letra) y ajustes generales.
- [x] Funciona sin internet (service worker) e instalable (manifest + ícono propio en negro y turquesa).

*Hecho en local (v0.2.0) y probado en vista previa. Falta probarlo en el iPhone real: suavidad, pantalla encendida y uso sin internet. Extras: teclado o pedal (espacio y flechas), fijar guiones, deshacer al borrar, historial de lecturas.*

**Listo cuando:** en el iPhone abres un guion, le das play, y el texto sube a ritmo constante sin que la pantalla se apague, incluso sin internet.

### Fase 2 — Modo grabación y presentación (2–3 días)
- [x] **Modo espejo**: texto invertido horizontal o vertical, para usarlo con un vidrio de teleprompter físico.
- [x] **Modo cámara frontal**: el texto se coloca arriba, pegado a la cámara (Dynamic Island), para que mires casi al lente.
- [x] **Grabar video con el texto encima** (cámara + micrófono con `getUserMedia` y `MediaRecorder`): el texto se ve solo en pantalla y no sale en el video. Al terminar, guardar o compartir el video. *Hay que probar que funcione en el iPhone en modo app; si falla, queda solo en Safari.*
- [x] Marcas dentro del guion: `[PAUSA]`, `[RESPIRA]`, `**énfasis**`, y colores para cambios de sección.
- [x] Control desde fuera:
  - teclado Bluetooth o pedal pasador de diapositivas (espacio = pausa, flechas = velocidad);
  - botones de volumen: iOS no los entrega a la web, se descarta.

*Hecho en local (v0.4.0) y probado en vista previa:*
- *espejo ↔ ↕ o ambos;*
- *texto arriba, junto a la cámara (guía al 13 % y el resto difuminado);*
- *botón de cámara con vista de la frontal o la trasera y un control para oscurecer el video detrás del texto;*
- *botón rojo de grabar (con cuenta 3-2-1), contador de tiempo y panel "Video listo" para guardar en Fotos o compartir;*
- *marcas `# Sección`, `**énfasis**`, `[PAUSA]` (se detiene), `[PAUSA 3]` (espera y sigue) y `[RESPIRA]`, que no cuentan como palabras, con una barra para insertarlas en el editor;*
- *teclas para teclado o pedal: espacio, Av Pág, ↑↓, ←→, Re Pág, Inicio, R y Esc.*

*La grabación se probó con una cámara simulada (graba MP4). Falta probar la cámara real en el iPhone y en modo app.*

**Listo cuando:** grabas un video de 1 minuto leyendo el guion, con el texto encima, y lo guardas en Fotos.

### Fase 3 — Avance por voz (3–4 días, experimental)
- [x] El texto avanza siguiendo lo que dices (reconocimiento de voz en es-VE): compara las palabras reconocidas con la posición en el guion y desplaza suavemente.
- [x] Si no te escucha, se queda quieto; si improvisas, espera a que vuelvas al texto.
- [x] Interruptor entre "velocidad fija" y "sigue mi voz".
- [x] *Riesgo:* el reconocimiento de voz en el iPhone puede no funcionar en modo app, o junto con la grabación de video. Se prueba al inicio de la fase; si falla, se queda como función solo de Safari, o se descarta.

**Listo cuando:** lees un párrafo a ritmo irregular y el texto te sigue sin adelantarse.

*Hecho en local (v0.6.0) con dictado simulado en la vista previa:*
- *botón de micrófono en la lectura y opción «Avance del texto» en Ajustes;*
- *la palabra que dices queda resaltada sobre la línea guía;*
- *si improvisas, el texto se queda quieto y avisa «Esperando que vuelvas al texto…»;*
- *tolera acentos, errores pequeños del dictado, números dichos en palabras y palabras saltadas;*
- *si saltas lejos, te encuentra con una frase clara de 5 o más palabras;*
- *si deslizas a mano, sigue escuchando desde ahí;*
- *al decir las últimas palabras, termina solo;*
- *el iPhone corta el dictado tras un silencio: se vuelve a abrir solo.*

*Falta probarlo en el iPhone real (necesita https).*

### Fase 4 — "Extensión" de Safari: enviar texto al teleprompter (1–2 días)
- [x] **Marcador "→ Teleprompter"**:
  - funcionamiento: en cualquier página tomas el texto seleccionado (o el artículo, si no hay selección) y lo envías al teleprompter;
  - cómo se pasa el texto: por el portapapeles más la apertura de la app con `#importar`. No va en la dirección, para no exponer el contenido ni chocar con el límite de largo;
  - página de instalación con instrucciones paso a paso para iPhone, porque en Safari iOS el marcador se crea editando uno normal.
- [x] **Atajo de iOS "Enviar a Teleprompter"** en el menú Compartir:
  - recibe texto de cualquier app (Safari, Notas, Mail, PDF), lo copia y abre el teleprompter;
  - ~~se comparte como enlace de iCloud~~: se arma a mano en 4 pasos, con la guía de `bookmarklet.html`. El enlace de iCloud solo se puede generar desde tu iPhone, una vez creado el atajo.
- [x] En la app: al abrir con `#importar`, ofrecer "Nuevo guion con el texto copiado" y limpiar el texto pegado (quitar menús, espacios dobles, enlaces).

*Hecho en local (v0.3.0) y probado en vista previa: el marcador funciona en otra página, la limpieza quita enlaces, notas [1] y menús, y `#importar` abre la hoja para pegar. Importante: en el iPhone un enlace no abre la app instalada (Safari y la app guardan sus datos por separado). Por eso el puente es el portapapeles: copias, abres Teleprompter y tocas **Pegar**. Falta probar el marcador y el atajo en el iPhone real.*

**Listo cuando:** seleccionas un párrafo en Safari, tocas el marcador o el atajo, y aparece como guion nuevo listo para leer.

### Fase 5 — Organización y respaldo (1–2 días)
- [x] Carpetas o etiquetas (por cliente, red social o tema) y guiones fijados.
- [x] Historial: cuándo y cuántas veces se leyó cada guion, con la duración real frente a la estimada.
- [x] Exportar e importar respaldo (`.json`) e importar archivos `.txt` y `.md`.
- [x] Recordatorio de respaldo, igual que en Finanzas.

*Hecho en local (v0.5.0) y probado en vista previa:*
- *etiquetas por guion (sugiere las que ya existen y no repite aunque cambien las mayúsculas);*
- *filtros en Guiones (Todos, Fijados, #etiqueta); el buscador también encuentra etiquetas;*
- *historial por guion: lecturas, duración real frente a la estimada, tu ritmo real en palabras por minuto, y lecturas parciales marcadas;*
- *exportar respaldo `.json` (en el iPhone abre Compartir → Guardar en Archivos);*
- *restaurar combinando, sin borrar nada;*
- *importar varios `.txt` o `.md` a la vez (en Markdown las secciones y negritas se conservan y se quitan enlaces, código e imágenes);*
- *recordatorio de respaldo cuando tienes 3 o más guiones y pasó más de un mes, con "Ahora no" por 7 días.*

### Fase 6 — Pulido (1–2 días)
- [ ] Accesibilidad: contraste, tamaños grandes, VoiceOver en la biblioteca, reducir movimiento.
- [ ] Modo horizontal (para el trípode) y bloqueo de toques accidentales durante la lectura.
- [ ] Pruebas en el iPhone real:
  - instalación desde Safari;
  - funcionamiento sin internet;
  - grabación y voz;
  - batería en sesiones de 20 minutos.
- [ ] Agregar el teleprompter a la página de inicio y al `PROYECTO-GENERAL.md`.

### Fase 7 — Opcional: extensión real de Safari (solo con Mac)
- [ ] Empaquetar el marcador como Safari Web Extension: un botón en la barra de Safari y en el menú contextual "Enviar al teleprompter".
- [ ] Requiere Xcode en una Mac y una cuenta de Apple Developer. Si no hay Mac, esta fase no se hace y el marcador más el atajo cubren la necesidad.

---

## Arquitectura técnica
- **Archivos:**
  - `index.html`, `styles.css` (importa `gm-kit`), `app.js`, `sw.js`, `manifest.webmanifest`, `icons/`;
  - `bookmarklet.html` (página para instalar el marcador).
- **Datos:** `localStorage` con la clave `teleprompter.v1`. Los guiones muy largos o los videos temporales van a IndexedDB.
- **Modelo:**
  ```
  { version, settings:{speed, fontSize, lineHeight, mirror, guidePos, mode:'fijo'|'voz', countdown},
    scripts:[{id, title, body, tags[], pinned, settings?, createdAt, updatedAt, reads:[{date, seconds}]}] }
  ```
- **Caché:** nombre `teleprompter-vX.Y.Z`. Al actualizarse, la app borra solo las cachés que empiezan con `teleprompter-`, para no tocar las de Finanzas.
- **Pruebas:** vista previa local con el mismo `dev_server.py`, en tamaño iPhone 430×932, y luego prueba en el iPhone real en cada fase.

## Riesgos y cómo se manejan
| Riesgo | Plan |
|---|---|
| La pantalla se apaga durante la lectura en modo app | Wake Lock; si falla, un video mudo invisible en bucle (técnica conocida); si no, aviso de desactivar el bloqueo automático |
| La cámara o la voz no funcionan en modo app | Probar al inicio de las Fases 2 y 3; si falla, abrir esas funciones en Safari normal |
| El iPhone no deja leer el portapapeles sin un toque | Siempre pedir un toque del usuario ("Pegar guion") |
| Desplazamiento con saltos en guiones largos | Mover con `transform: translateY` y aceleración por GPU, no con `scrollTop` |

## Orden sugerido y estimación
Fase 0 → 1 → 4 → 2 → 5 → 3 → 6 (→ 7). Total: unas **2 a 3 semanas** de trabajo por partes.
La Fase 4 va antes porque es la que pediste y es corta. La voz (Fase 3) va al final porque es la más incierta.

## Futuro (anotado, no se desarrolla aún)
- **Gestor de prompts** (subproyecto 3): biblioteca de prompts de uso diario, con el mismo marcador o atajo para insertar o copiar un prompt en ChatGPT, Claude, etc. Reutiliza casi todo lo de la Fase 4.
