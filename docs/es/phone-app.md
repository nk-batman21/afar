# La app del teléfono

<sub>[English](../phone-app.md) · [Tiếng Việt](../vi/phone-app.md) · [简体中文](../zh-CN/phone-app.md) · [日本語](../ja/phone-app.md) · [한국어](../ko/phone-app.md) · **Español** · [Português (Brasil)](../pt-BR/phone-app.md) · [Deutsch](../de/phone-app.md) · [Français](../fr/phone-app.md)</sub>

La app de Afar funciona en el navegador de tu teléfono, tablet o computadora. No necesitas descargarla de una tienda: al escanear el código QR de vinculación se abre la app y puedes añadirla a la pantalla de inicio. Las capturas de esta guía se tomaron en el modo de demostración, con datos ficticios.

## Inicio: todas las sesiones de la computadora

<img src="../media/screens/phone-home.webp" width="300" alt="Inicio en DEV-LAPTOP: botones para elegir la computadora, el filtro Todos los proyectos, dos sesiones pendientes en Te necesita, las sesiones recientes con su entorno, la sección Proyectos y un campo para iniciar una sesión en site.">

- **Te necesita** aparece al principio de la lista con las sesiones que esperan una aprobación o una respuesta.
- **Recientes** muestra las sesiones activas y recientes, la cuenta y el entorno en que se ejecutan (Terminal, Desktop o VS Code).
- Si vinculaste el teléfono a varias computadoras, usa los botones de la parte superior para cambiar de una a otra. En **Todos los proyectos** puedes elegir qué proyectos quieres ver.
- Para actualizar la lista, desliza el dedo hacia abajo desde el principio y suelta cuando se complete el anillo alrededor del botón de la computadora. Si lo sueltas antes, la lista vuelve a su sitio sin actualizarse.
- Mantén pulsada una sesión para fijarla, cambiarle el nombre, archivarla o eliminarla. Solo aparece fijada en el dispositivo donde la fijaste. No puedes eliminar una sesión que está trabajando ni una conversación que siga abierta en un proceso de Claude Code: ciérrala primero en la computadora. Al eliminarla, desaparece tanto de la lista como de las búsquedas, incluso después de recargar.
- Solo se pueden archivar las sesiones de Claude Desktop. Antes de archivar o eliminar una sesión, Claude Desktop pide confirmación en la computadora y el teléfono espera la respuesta. En **Archivadas**, en la pantalla de inicio, verás las sesiones archivadas de Desktop y la opción **Restaurar**. Si intentas eliminar la sesión de Claude Desktop donde se ejecuta Afar, se archiva: Desktop no permite borrar la propia sesión que envía la solicitud.

<img src="../media/screens/phone-home-dark.webp" width="300" alt="La misma pantalla de inicio con el tema oscuro.">

La app utiliza el tema claro u oscuro de tu teléfono.

## Una sesión en vivo

<img src="../media/screens/phone-thread.webp" width="300" alt="La sesión de checkout muestra un cambio de código, una migración que se ejecutó y la respuesta de Claude a medida que la escribe. Hay dos de cuatro tareas completadas. En el cuadro de mensaje se ve Opus 5.5, Alto y Manual.">

Las respuestas aparecen a medida que Claude escribe. Puedes tocar el paso de una herramienta para ver qué hizo. Las ediciones muestran las diferencias entre versiones, la lista de tareas refleja el progreso y puedes desplegar el razonamiento. Los bloques de código y las tablas se presentan igual que en la computadora.

- **Mensajes anteriores.** Desplázate hacia arriba para cargarlos en grupos de hasta 100. Funciona tanto en las sesiones activas como en las conversaciones cerradas y se conserva tu posición de lectura.
- **Recargar la conversación.** Desde el final del hilo, haz un gesto largo hacia arriba, más allá del último mensaje. Un gesto corto cerca del cuadro de mensaje no recarga nada.
- **Escuchar una respuesta.** Toca el altavoz que hay debajo de una respuesta para oírla en su idioma y vuelve a tocarlo para parar. Se salta los bloques de código y solo usa las voces guardadas en el teléfono, así que el texto no sale de él.
- **Errores y rechazos.** Si un turno termina con un error de la API, verás la línea roja de Claude Code con el tipo de error, el estado HTTP y los detalles que da Claude Code. Si el problema puede resolverse solo, verás también una indicación. Si se rechaza una solicitud, aparecen la explicación y la categoría del rechazo. La notificación usa el mismo texto. Estas líneas solo se ven en vivo y no aparecen al cargar la conversación más tarde.
- **Cerrar un panel.** Desliza el dedo hacia abajo desde el tirador, el título o cualquier zona del panel que no se desplace, igual que en iOS.

## Aprobaciones

<img src="../media/screens/phone-approve.webp" width="300" alt="El teléfono pide permiso para ejecutar npm run migrate:dev en ~/code/shop-api. Yes permite esta ejecución. Al mantener pulsada la segunda opción se permiten futuras ejecuciones de migrate:dev en este proyecto. La opción No rechaza la solicitud.">

Cuando Claude pide permiso para usar una herramienta, el teléfono muestra las mismas opciones que Claude Code para esa solicitud, con el mismo texto y en el mismo orden:

- **Yes** permite esa llamada una sola vez. Basta con tocar la opción.
- **Yes, and don't ask again for ...** aparece cuando Claude Code propone una regla. Se aplica exactamente la regla que ves. Si se guarda en los ajustes de Claude Code para este proyecto o para todos, debes mantener pulsada la opción un momento para que un toque accidental no añada la regla. Si solo dura esta sesión, basta con tocarla.
- **No, and tell Claude what to do differently** abre un campo donde puedes explicar qué debería cambiar Claude. Si solo quieres rechazar la solicitud, envía la nota vacía.

Si la herramienta no tiene una vista propia, como ocurre con algunas herramientas MCP, verás sus datos de entrada debajo del nombre. Si se sobrescribe un archivo que la computadora no puede comparar porque es demasiado grande o no se puede leer, la app lo indica en lugar de presentarlo como archivo nuevo. Para responder a un plan desde el teléfono, elige **Yes, manually approve edits** para aprobar cada edición a mano o **Tell Claude what to change** para pedir cambios. Las demás opciones del plan se eligen en la computadora.

La pregunta aparece en la computadora al mismo tiempo: se acepta la primera respuesta que llegue. Si el teléfono pierde la conexión, no se aprueba nada y la solicitud de Claude Code sigue en la computadora.

## Preguntas de Claude

<img src="../media/screens/phone-question.webp" width="300" alt="El modo prudente pregunta si Claude puede abrir pay.example.net en el perfil Personal. Está seleccionado el permiso para esta sesión. También puedes permitir siempre example.net, rechazar la solicitud por ahora o elegir Otra. Enviar respuesta confirma tu elección.">

Si Claude te hace una pregunta con varias opciones, elige una (u **Otra** para escribir tu propia respuesta) y toca **Enviar respuesta**.

## Mensajes, fotos y archivos

<img src="../media/screens/phone-composer.webp" width="300" alt="El menú del botón más muestra Agregar foto, Añadir archivo (se guarda en uploads/ dentro de la carpeta del proyecto) y Comandos /.">
<img src="../media/screens/phone-slash.webp" width="300" alt="Al escribir /rev, el menú muestra /review y el comando del proyecto /deploy-preview.">

- Escribe un mensaje y envíalo. También aparecerá en la sesión de la computadora.
- Con **+** puedes añadir fotos de la cámara o la fototeca y archivos de cualquier tipo de hasta 25 MB cada uno. Los archivos se guardan por día en `uploads/`, dentro de la carpeta del proyecto.
- Escribe `/` para ver los comandos disponibles: los integrados que se pueden usar desde el teléfono, además de tus comandos y skills y los del proyecto. Los comandos que abren un panel y esperan que pulses teclas en la terminal no aparecen porque el teléfono no podría cerrar ese panel. Por ejemplo, `/usage` (y `/cost`, `/stats`), `/skill-doctor` y `/release-notes`. Puedes consultar el uso en las opciones de la sesión. Si escribes `/plan` sin más, activas el modo Plan, igual que desde el menú de modos.
- Para escribir un mensaje largo, arrastra o toca el tirador del borde superior del cuadro de mensaje. El editor gana altura. Para reducirlo, arrastra hacia abajo, vuelve a tocar el tirador o envía el mensaje.
- Si envías un mensaje mientras Claude está trabajando, queda en cola igual que si lo hubieras escrito en la terminal. A partir de Claude Code 2.1.335, Claude Code lo recibe de inmediato y lo lee al terminar el paso actual. En versiones anteriores, la computadora lo retiene hasta el final del turno. **Enviar ya** detiene el paso en curso y envía el mensaje a continuación.
- **Editar** y **Quitar** solo aparecen mientras la computadora retiene el mensaje. Una vez que Claude Code lo recibe, ya no puede devolverlo. Si tocas **Quitar**, verás **Quitando** hasta que la computadora confirme. Si ya es tarde, el mensaje indica **Claude Code ya lo tiene**.
- El botón de detener termina el turno en curso, como Esc en la terminal. También detiene los comandos de shell de ese turno que de otro modo quedarían en segundo plano al interrumpirlo. Los comandos que Claude inició expresamente en segundo plano siguen en marcha. Puedes detenerlos en el panel [Agentes](#agentes).

## Modelo, esfuerzo y modo de permisos

<img src="../media/screens/phone-session-sheet.webp" width="300" alt="Release notes 0.4 usa Opus 5.5, el modo Manual y el nivel de esfuerzo Alto. El modo rápido figura como Desconocido. El contexto está al 42 %, el límite de 5 horas al 83 % y el semanal al 31 %. Las barras indican cuándo se restablecen los límites.">
<img src="../media/screens/phone-model.webp" width="300" alt="La lista ofrece Predeterminado (recomendado), con Opus 5.5, y muestra Opus 5.5 seleccionado, Fable 5.2, Sonnet 5.5 y Haiku 5.5. En Más modelos aparecen Opus 5.5 1M y Opus en modo plan.">

Toca el selector situado encima del cuadro de mensaje (por ejemplo, **Opus 5.5 · Alto · Manual**) para abrir las opciones de la sesión:

- **Modelo.** La lista sigue el orden del comando `/model` de Claude Code: **Predeterminado (recomendado)**, los modelos actuales por versión y **Más modelos**.
- **Esfuerzo** y **Modo rápido** están disponibles si el modelo los admite. Al cambiar de modelo, el campo de esfuerzo queda sin nivel hasta que el siguiente paso de la sesión indique cuál está usando Claude Code.
- **Modo de permisos.** El teléfono ofrece los modos que la computadora permitiría en esa sesión. En Claude Desktop (Claude Code 2.1.335 o posterior) puedes elegir cualquiera de los modos disponibles en Desktop. Si el nuevo modo pide menos confirmaciones, primero debes confirmarlo en el teléfono, con el bloqueo de pantalla o manteniendo pulsada la opción. Luego debes aprobarlo en la computadora antes de que se aplique. En una terminal, el teléfono solo puede activar el modo Plan. Claude Code no permite a un plugin cambiar a otros modos en una sesión de terminal abierta.
- **Modo rápido** indica **Desconocido** si la computadora no puede leer el ajuste.
- También verás el uso de contexto y cada límite del plan que comunique la computadora, con los nombres de la página de uso de Claude: **5 horas**, **Esta semana** o **Límite de gasto**. Cada límite tiene una barra y la hora del próximo restablecimiento si es hoy, o el día de la semana si es más adelante. Una cuenta que solo tenga límite semanal mostrará únicamente esa barra. Si una sesión se detiene por un límite, indica cuál y cuándo se restablecerá.
- Otras opciones son **Mantener la pantalla encendida**, **Comandos /**, **Continuar en otra cuenta** ([Cuentas](accounts.md)) y **Ocultar en los dispositivos**.

## Sesiones nuevas

<img src="../media/screens/phone-new-session.webp" width="300" alt="Dónde empezar en DEV-LAPTOP: Elige una carpeta en DEV-LAPTOP, Carpeta nueva y la lista Proyectos con site, dev, shop-api, tools, garden y sketchbook y sus rutas.">

Toca el campo de la parte inferior de la pantalla de inicio para abrir **Nueva sesión**. Allí verás la carpeta, el modelo y el modo de permisos. Toca el nombre de la carpeta para elegir otro proyecto, explorar las carpetas de la computadora o crear una nueva. Si hay una terminal y Claude Desktop disponibles, puedes elegir dónde se abrirá la sesión. Si Claude Code aún no confía en la carpeta, primero te pide confirmación. También puedes continuar una conversación que se cerró en la computadora.

- **Fotos y archivos.** Los adjuntos que añadas con **+** se envían con el primer mensaje y se guardan en la carpeta de la sesión nueva, igual que con los demás mensajes.
- **Carpetas donde Afar no está activo.** Si inicias una sesión de terminal en una carpeta donde Afar no está habilitado, el parámetro `--settings` de Claude Code lo activa solo para esa sesión, sin escribir un archivo de ajustes. Claude Desktop no admite ese parámetro por sesión. En ese caso, o si la propia carpeta desactiva Afar de forma explícita, la app impide iniciar la sesión e indica el motivo.
- **Modo de permisos.** El menú usa los nombres y el orden de Claude Desktop. Cuando la computadora lo recomienda, aparece **Automático (Recomendado)**. **Manual** corresponde al modo predeterminado de Claude Code. Los modos que no se pueden iniciar desde el teléfono aparecen desactivados con el motivo. En la terminal, **Automático** y **Omitir permisos** están disponibles después de aceptarlos en Claude Code en la computadora. En Claude Desktop, la sesión nueva puede usar como máximo los permisos de la sesión en la que se ejecuta Afar. No puede iniciarse en **No preguntar**.

## Agentes

<img src="../media/screens/phone-agents.webp" width="300" alt="Una barra sobre la sesión indica 3 agentes trabajando. El panel Agentes muestra tres tareas: ejecutar las pruebas de checkout, buscar el código de redondeo y consultar la documentación de la API. La última figura En segundo plano. Cada tarea muestra su tipo y el tiempo que lleva en marcha.">

Cuando Claude ejecuta subagentes, una barra en la parte superior de la sesión indica cuántos están trabajando. Tócala para verlos, incluidos los que se ejecutan en segundo plano, y consultar los pasos de cada uno.

El mismo panel muestra los comandos y monitores en segundo plano. Abre uno para ver las últimas líneas de su salida y las opciones **Actualizar** y **Detener**. Para detenerlo se aplican las reglas de permisos de Claude Code. El teléfono te avisa si una regla lo impide o si todavía no hay salida que mostrar. En la pantalla de inicio, una segunda línea bajo el título te indica si una sesión inactiva aún tiene agentes o comandos en marcha.

## Archivos

<img src="../media/screens/phone-files.webp" width="300" alt="En Archivos, Cambiados por Claude muestra README.md y src/cart.ts. Todos los archivos incluye las carpetas docs y src, el campo Buscar por nombre y la nota Los archivos que envías se guardan en uploads/, por día.">

El botón de carpeta en la parte superior de la sesión abre **Archivos**. Primero aparecen los archivos que cambió Claude. A continuación puedes explorar toda la carpeta del proyecto o buscar por nombre.

## Chrome en una sesión

<img src="../media/screens/phone-chrome.webp" width="300" alt="Claude indica que usa el perfil Work de Chrome. Los pasos desplegados muestran la página de precios, las capturas de los precios mensuales y anuales y la selección del precio anual.">

Con [Chrome conectado](chrome.md), cada paso en el navegador y sus capturas de pantalla aparecen en la sesión.

## En un navegador de escritorio

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../media/screens/desktop-dark.webp">
  <img src="../media/screens/desktop-light.webp" width="100%" alt="Vista de escritorio: a la izquierda, Nueva sesión, Buscar sesiones (Ctrl K) y las sesiones agrupadas por proyecto. En el centro, un comando espera aprobación con la indicación Pulsa un número para elegir y luego Intro. A la derecha, Entorno muestra Esta computadora, Contexto y límites, Lista de tareas, Resultados y Sesión.">
</picture>

En una pantalla ancha verás:

- Una **barra lateral** con las sesiones agrupadas por proyecto, **Nueva sesión** y **Buscar sesiones** (Ctrl K).
- La sesión en el centro. Para responder a una solicitud de aprobación, pulsa la tecla del número correspondiente y luego Intro.
- Un panel derecho con **Entorno** (computadora, contexto y límites, lista de tareas, resultados y acciones de la sesión) y **Archivos**.
- Al pasar el puntero sobre una sesión, haz clic en **…** para fijarla, cambiarle el nombre, archivarla o eliminarla. Puedes actualizar la vista con el botón superior o con Alt+R (⌥+R en Mac).
- El menú de la cuenta muestra cada límite del plan con su barra y el día en que se restablece, igual que en las opciones de la sesión.

Vincula el navegador con `/afar pair link` o abre el enlace que aparece debajo del código QR en el panel de `/afar`.

## Notificaciones

Afar te avisa cuando Claude necesita una decisión o cuando termina. Mientras usas la computadora no envía notificaciones al teléfono. La app necesita HTTPS para recibirlas, por lo que no funcionan con un relay que use HTTP sin cifrado. En iPhone, necesitas iOS 16.4 o posterior y abrir la app desde la pantalla de inicio. La pantalla de bloqueo muestra un texto genérico, salvo que actives los detalles en los ajustes de la app.

## Bloqueo de la app

Puedes activar el bloqueo al terminar la vinculación o más tarde desde los ajustes. Si vuelves a abrir Afar después de cinco minutos sin usarlo, te pedirá Face ID, la huella o el código del dispositivo.

## Idioma

La app usa el idioma de tu teléfono o el que elijas en los ajustes: English, Tiếng Việt, 简体中文, 日本語, 한국어, Español, Português (Brasil), Deutsch o Français.

## Varias computadoras y dispositivos

Puedes vincular un teléfono a varias computadoras y cambiar de una a otra desde la pantalla de inicio. Para añadir otra, toca **Vincular otra computadora** en los ajustes de la app y escanea el código QR de `/afar` en esa computadora. Se suma a la app que ya usas, aunque tenga su propio relay y su propia dirección. También puedes vincular varios teléfonos y navegadores a la misma computadora. En la computadora verás cada dispositivo y la última vez que se conectó. Puedes quitarlo desde cualquiera de los dos lados. Los dispositivos que pasan 30 días sin usarse se eliminan automáticamente.

## Ya no está emparejado

Si se quitó el dispositivo desde la computadora o se restableció la vinculación, aparecerá **Ya no está emparejado**. Toca **Emparejar de nuevo** y escanea un código nuevo desde `/afar` en la computadora.
