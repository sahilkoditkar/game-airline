# Contrail

An airline tycoon game that runs in the browser. Open airports, draw routes on a real world map, buy aircraft, untangle your hubs, and work up to all 197 countries.

![A network across Europe, Africa and Asia](docs/screenshot.jpg)

It is plain HTML, CSS and JavaScript. There is no build step, no server and nothing to install, so any static host can serve it.

## Play it on GitHub Pages

1. In this repository, open **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Pick **main** and **/ (root)**, then **Save**.

After a minute the game is live at `https://<your-username>.github.io/game-airline/`. Every later merge into `main` updates it.

To play locally, open `index.html` in a browser.

## What is in the game

- **197 countries and 409 cities**, with demand based on real population, wealth and distance
- **Passengers with destinations** who change planes across your network, so hubs matter
- **Eight aircraft** to develop, from a 50-seat turboprop to a supersonic jet
- **Airports in eight sizes**, each limiting how many people and aircraft fit
- **Storms, strikes, fuel shocks, festivals** and decisions with trade-offs
- **Contracts, 20 goals, seven scenarios** with star ratings, and a sandbox
- An **operations centre** that can run the day-to-day once the network gets large
- Works with mouse, touch and keyboard, and saves in the browser as you play

## Working on it

`main` is what players get. Make changes on a branch, then merge it into `main`.

| Path | What it holds |
|---|---|
| `js/content.js` | Aircraft, prices, upgrades, goals, scenarios. Most balance changes happen here |
| `js/sim.js` | The simulation. No page code, so it also runs in Node |
| `js/map.js` | The canvas map, drawing and pointer input |
| `js/ui.js`, `js/main.js` | Panels, title screens, saves and the game loop |
| `js/bot.js` | A computer player, used by the tests |
| `tools/cities.txt` | The list of countries and cities |

Run the tests with Node 22 or later:

```bash
npm test
```

After editing `tools/cities.txt`, rebuild `js/world-data.js`:

```bash
npm install && npm run build:world
```

## Credits

- Borders: [Natural Earth](https://www.naturalearthdata.com/) (public domain), through [world-atlas](https://github.com/topojson/world-atlas). Borders are simplified and are not a statement about any dispute.
- City locations: [GeoNames](https://www.geonames.org/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
- Typefaces: Kanit and Barlow, under the SIL Open Font License (see `fonts/`)
