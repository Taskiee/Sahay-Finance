# Run Sahay Finance locally

From the project workspace, start the local backend with Node.js 24:

```powershell
node "Sahay Finance/server.js"
```

Open the local address printed in the terminal. The default is http://127.0.0.1:4317. Keep the terminal open while using the app.

## Administrative screens

- **Sync** shows the last saved time and reloads the latest workspace from this computer. Saves use a revision check to prevent one browser tab overwriting another.
- **Share** downloads a CSV summary with business totals. Share it manually with the intended recipient.
- **Backup & Restore** exports the full workspace as a Sahay JSON file. Restore requires choosing the file and confirming replacement. The server checks the file before saving it.
- **Utilities** exports items and parties as CSV, applies a confirmed bulk sale-price adjustment, and verifies the structure and references of saved data.
- **Settings** saves the business display name, default payment type, and default Home sales period.

The backend stores the workspace under `.local-data` inside the Sahay Finance folder. The prototype is a single local workspace. It starts with the fictional reference shop, and transaction forms save drafts separately from the posted sample figures. Opening the HTML file directly uses an in-memory preview.

Cloud or multi-device sync, online sharing, accountant access, Tally exchange, CSV import, barcode utilities and the full Vyapar settings catalogue are outside this build.
