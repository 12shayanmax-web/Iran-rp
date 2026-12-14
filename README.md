# Living City — Pre-Alpha 0.2

A browser-based social city prototype. This milestone adds a small playable test district to the game-style menu.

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

## Current playable test build
- Temporary session nickname (not an account; cleared when the browser tab/session ends).
- A loading presentation that prepares the built-in scene. No separate map, vehicle, texture, or model files are downloaded during gameplay.
- Three.js is bundled with the site at build time; all test scene geometry is generated locally by the game code.
- Three-person and first-person camera toggle (V on desktop).
- Walking, running, jumping, and entering/exiting the five parked test vehicles.
- Distinct sedan, SUV, coupe, pickup and sport test-car shapes with different handling values.
- Basic arcade vehicle handling: acceleration, reverse, steering, rolling wheels and simple world collision.
- Desktop keyboard/mouse and mobile touch joystick, look-drag, jump, run, throttle and brake controls.
- Quality presets, camera sensitivity, sound level, control handedness and touch-control size.
- A custom circular minimap inspired by familiar open-world HUD conventions; it does not use any GTA map or assets.

## Controls
Desktop: WASD / arrows to move and drive, Shift to run, Space to jump, E to enter/exit a nearby car, V to change camera, right mouse button + drag to look, Esc to pause.

Mobile: left virtual stick to move/steer, drag the right side of the screen to look, and on-screen buttons for jump/run/vehicle entry, throttle and brake.

## Not implemented yet
Online multiplayer, accounts, NPC pedestrians, production vehicle models, traffic AI, advanced simulation physics, finished city map, character customization and social features are not included in this test build. The five current vehicles are placeholder environmental vehicles for interaction and handling tests, not the final player-owned vehicle roster.

## Render Static Site
- Build command: `npm run build`
- Publish directory: `dist`
