# Kia Lease Mileage Tracker

A mobile-first app for tracking lease mileage. Log your odometer every so often and it shows whether you're over or under your allowance, how many miles you can drive per day, week and month, and what overage you're heading for at turn-in.

## Features

- **3D hero scene:** a car built in code (SUV or sedan, in your paint color) on a turntable you can spin with a finger. The ring on the floor fills with the share of miles used, and the white tick marks how much of the lease has passed.
- **Accurate allowance math**
  - Total allowance = miles per year × months ÷ 12
  - The allowance builds up **day by day** from the start date to the end date, and handles month-end and leap years
  - Over/under is measured **on the date of your latest reading**, not today, so going a few days without logging doesn't skew the numbers
  - End-of-lease projection uses your average pace since delivery (blended toward the allowance pace in the first week), with a separate 30-day pace beside it
  - Shows the projected overage cost and the date your allowance runs out at your current pace
  - Shows the remaining budget per day, week and month, counted from today
- **Odometer entry checks:** readings can't go backwards, can't be dated in the future, and can't sit below the delivery odometer. A likely typo, such as 1,000+ mi/day, gets a warning.
- **History:** every reading with miles driven since the one before, and over/under at that date. You can edit or delete any of them.
- **Interactive chart:** your miles against the allowance pace, plus a projection line. Tap any point for details.
- **Works offline and installs on your phone (PWA):** on iPhone, tap Share → *Add to Home Screen*. On Android, use *Install app*.
- **Private:** all data stays in the browser on your device. There are JSON backup/restore and CSV export.

## Development

```bash
npm install
npm run dev      # local dev server
npm test         # unit tests for the lease math
npm run build    # production build in dist/
```

Built with React, TypeScript, Vite, three.js and @react-three/fiber.

## Deploying

`.github/workflows/deploy.yml` builds and publishes to GitHub Pages on every push to `main`. Turn it on once under **Settings → Pages → Source: GitHub Actions**.
