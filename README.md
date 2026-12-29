# 3Words

3Words is a free web app for picking three words to carry into 2027. It works on a phone or a computer, and there is no sign-up.

Try it at https://3words.fun

Inspired by a beloved friend's annual three-word ritual.

## What's here

| Folder or file | What it does |
| --- | --- |
| `site/` | The app itself. Almost everything is in `site/index.html`, including the styles and the code. |
| `workers/api.js` | Counts the words people pick and shows the most picked ones. Runs at `/api/*`. |
| `workers/ideas.js` | Writes goal ideas, plans and short word stories with an AI model. Runs at `/api/ideas*`. |
| `workers/cards.js` | Makes the preview picture when someone shares their three words. Runs at `/c/*`. |

## What gets stored

The word counter keeps a random device ID, the words picked and the date. It also counts how often features like sharing get used. It does not store names or email addresses. Shared words travel in the link.

To limit heavy use, the counter and the AI ideas each keep a scrambled code made from the visitor's internet address and the date.

The notes people type to get AI ideas are sent to the model and are not saved. AI ideas and stories for a single word are saved so they only have to be written once.

## Running your own copy

The app runs on Cloudflare. There is no build step.

To see the page on your own computer, run this and open http://localhost:8000:

```
cd site
python3 -m http.server
```

The word counts, AI ideas and picture links need the three Workers:

- `api.js` needs a D1 database bound as `DB`. It makes most of its own tables. Add this one yourself: `CREATE TABLE historical_participation (source TEXT PRIMARY KEY, participants INTEGER NOT NULL);`
- `ideas.js` needs Workers AI bound as `AI` and a second D1 database bound as `DB` with the tables below.
- `cards.js` needs no settings.

```sql
CREATE TABLE cache (word TEXT PRIMARY KEY, ideas TEXT NOT NULL);
CREATE TABLE uses (day TEXT NOT NULL, k TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, k));
CREATE TABLE stories (word TEXT PRIMARY KEY, story TEXT NOT NULL, made TEXT DEFAULT CURRENT_TIMESTAMP);
```

The address `3words.fun` is written into the code, so change it to your own before you publish a copy.

## Updating the live site

Changes here do not go live by themselves. The site is published by uploading the `site` folder to Cloudflare.

## License

You can use, change and share this code under the [MIT License](LICENSE). Keep the copyright notice with it.

## Credits

Made by [Bob Carlton](https://www.bobcarlton.me/).

The fonts are Inter and Source Serif 4. They have their own license, the SIL Open Font License.
