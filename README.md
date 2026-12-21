# 🏁 GT3 Career – De cero a piloto (juego para celular)

Juego 3D para móvil (HTML5 + Three.js, sin instalación ni compilación). Se juega desde el navegador del celular y se puede **instalar como app** (PWA, funciona sin conexión).

## La historia
1. **Trabaja**: reparte pizzas por la ciudad (a pie o en tu auto) o cambia ruedas en el taller (minijuego).
2. **Compra tu PC** y un **volante con pedales** en TechZone.
3. **Practica** en el simulador de tu casa y **gana torneos** (Novato → Amateur → Pro → Masters).
4. Los **equipos te ofrecen contrato** (Rookie Racing, Velocità Motorsport, Apex Works Team).
5. Corre el **campeonato GT3**: clasificación, parrilla, carrera de 6 vueltas, **boxes con parada obligatoria** (cambio de neumáticos y combustible), desgaste, penalizaciones y puntos.

## Características
- Mundo abierto: ciudad con día/noche, casa con tu setup, auto propio, autódromo.
- Autos GT3 con física realista: modelo de neumáticos, transferencia de carga, aerodinámica, TC/ABS, caja secuencial, desgaste y combustible. (Marcas ficticias.)
- **Vista en primera persona** con cabina, volante giratorio, pantalla digital y retrovisor. También cámaras capó y persecución.
- 3 circuitos (+ versiones inversas), IA rival, pit lane con límite de velocidad.
- Controles táctiles: volante en pantalla, botones o giroscopio; pedales; palancas; ayudas Fácil/Normal/Pro.
- Guardado automático en el dispositivo.

## Jugar
- Abre `index.html` desde un servidor web (por ejemplo GitHub Pages) en tu celular, **en horizontal**, y usa "Añadir a pantalla de inicio".
- Local: `python3 -m http.server 8000` y abre `http://localhost:8000`.
- PC: WASD/flechas (conducir/caminar), E = acción, C = cámara, P = boxes, L = limitador, X/Z = marchas, M = teléfono, Esc = pausa, R = reponer auto.

## Estructura
`js/` módulos del juego (`carphys.js` física, `ai.js` rivales, `race.js` carreras, `world.js` mundo abierto, `career.js` progreso, etc.), `js/vendor/` Three.js (MIT).
