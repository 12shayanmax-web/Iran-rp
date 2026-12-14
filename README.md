# Living City — Pre-Alpha 0.2

A browser-based social city prototype with a small playable test district.

## Run locally

Requires Node.js 20+.

```bash
npm install
npm run dev
```

## Production build

```bash
npm run build
npm run preview
```

## Test district

- Temporary session nickname; this is not an account and is cleared when the browser session ends.
- A cinematic loading screen that prepares the built-in test scene.
- Procedural canvas textures for asphalt, concrete, grass, building facades and clothing. No separate map, vehicle, model or texture downloads are requested at game startup.
- Three.js and its geometry helpers are bundled by Vite at build time.
- A detailed stylized human player model with face, hair, clothing and walk animation.
- Third-person and first-person camera toggle (V on desktop), with a separate orbit camera so player turning does not spin the view.
- Walking, running, jumping, nearby vehicle entry/exit and five distinct test vehicles.
- Sedan, SUV, coupe, pickup and sport-car proportions with different arcade handling values.
- Basic vehicle handling: acceleration, reverse, steering, wheel rotation and simple collision.
- Desktop keyboard/mouse plus mobile touch joystick, camera drag, jump, run, throttle and brake.
- Graphics presets, camera sensitivity, sound level, control handedness and touch-control size.
- A custom circular minimap inspired by open-world HUD conventions; no GTA map or original game assets are used.

## Controls

Desktop: WASD / arrows to move and drive, Shift to run, Space to jump, E to enter/exit a nearby car, V to change camera, right mouse button + drag to look, Esc to pause.

Mobile: virtual stick to move or steer, drag the open side of the screen to rotate the camera, and on-screen buttons for jump/run/vehicle entry, throttle and brake. The stick and camera-look side switch with the handedness setting.

## Not implemented yet

Online multiplayer, accounts, NPC pedestrians, production vehicle models, traffic AI, advanced simulation physics, the finished city map, character customization and social features are not included. The five current cars are test vehicles for interaction and handling, not the final player-owned vehicle roster.

## Render Static Site

- Build command: `npm run build`
- Publish directory: `dist`
