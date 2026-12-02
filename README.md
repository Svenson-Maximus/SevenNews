# SEVEN.

*A daily exploration of things worth knowing*

The reader collects RSS and Atom feeds, opens available article text in a clean reading view, and lets you adjust what your feed prioritizes.

## Run locally

With Docker Desktop or Docker Engine running:

```sh
docker compose up --build -d
```

Then visit [localhost:8080](http://localhost:8080). Docker keeps your topics, saved stories, and collected articles in the `sevennews-data` volume.

The app also runs directly on Python 3.12 or newer, with no packages to install:

```sh
python sevennews.py
```

The direct Python launch stores your data in `.data/`. To move to a different port, set `SEVENNEWS_PORT` before launching. Install XeLaTeX and the standard TeX Live LaTeX packages for PDF generation. Docker includes them.

## Use the reader

- In **Topics**, enter a subject and optional related terms. The **More often** priority moves matching articles up in the feed. Topic names and terms match headlines, excerpts, and tags from subscribed sources. A topic can have zero matches when the current sources haven't published about it.
- **Dark mode** is in the top bar. The reader follows your device theme until you choose one and remembers the choice in that browser.
- **Practice recall** in the article reader starts a card linked to the story. Write a question and a short reference answer in your own words. In **Recall**, try answering before you reveal the saved answer and rate how much you remembered. Successful reviews use gaps of 1, 3, 7, 14, and 30 days. Missed cards return in ten minutes and partly recalled cards return the next day. Each browser keeps its own cards and review schedule.
- In **Recall → Spanish**, add a Spanish phrase and its English meaning or start with eight everyday phrases. Switch between **English → Spanish** and **Spanish → English** to review. Each direction follows its own spaced review schedule.
- **Learn** has a featured deep read that changes on Mondays in Zürich, plus reference material on AI, computer science, paleontology, science, world history, and Switzerland. Search English Wikipedia or tap a followed topic to look it up. Use **Practice recall** to make a card from a Wikipedia article. The reader requests Wikipedia text directly from Wikimedia in your browser and links to the original for citations, images, and tables. Reference collections such as the historical dictionary and OpenStax open on their own sites. **Learning in the news** opens the latest news for those subjects.
- **Book of the day** follows the Zürich date in the reader and the PDF. The catalog was collected from the Wikimedia API and mixes recent nonfiction with established books across the sciences and humanities. Each entry credits the Wikipedia revision used for its overview. Run `python build_book_catalog.py` to append more books while preserving the existing catalog order.
- **Daily reading** follows the news on the front page. One history article and one evolution or genetics article rotate with the Zürich date. Expand either article to read the Wikipedia text, see its source, or make a recall card.
- **Today’s workout** is on the front page. The weekly plan runs upper-body strength on Monday and Thursday, lower-body strength on Tuesday and Friday, cardio on Wednesday and Saturday, and stretching on Sunday. It follows your device’s local date.
- **Print → Open PDF** opens an A4 newspaper typeset with XeLaTeX in three columns at 10 pt. Topic labels run across the top of each page. The edition aims for 7–13 pages, gives the daily readings space in short issues, and drops optional second stories from especially long issues. It starts with attributed daily wisdom, a book summary, and philosophy. The private reader selects complete articles, including up to two AI and computer science stories and two world stories. Long history and fossil articles can continue across pages. A labeled background feature fills an unavailable news slot where available.
- **Research paper of the day** includes the authors’ abstract and conclusion plus a DOI link to the full paper. The selection looks for cited, openly licensed work from the past year in selected computer science and machine learning journals. Recent philosophy research is linked in **Philosophy**.
- **Archive.** The public news snapshot covers up to the past seven days as reported by the source feeds. The private reader stores collected metadata in SQLite without an automatic expiry and shows the newest 900 stories plus any saved stories. Full text enters the local cache when the ordinary reader opens an accessible story. Use your PDF viewer to save a daily edition to keep it.
- **Geography** asks where a named place is. Tap the map, then give its capital or local equivalent and estimate its population. Use a whole count or add `m` for millions. The map has regional views, zoom, and dots for small places. The daily rotation includes 198 entries, covering the 193 UN members, both UN observer states, Kosovo, Taiwan, and the Gaza Strip as a separate geography entry within the State of Palestine. Population answers show their date and source. The map uses [Natural Earth](https://www.naturalearthdata.com/downloads/50m-cultural-vectors/) boundaries. Run `python build_geography.py` to regenerate the bundled data.
- **Today** shows 42 distinct stories by default when enough are available. It starts with stories published over the past 24 hours, gives Switzerland, world news, and learning each a section, and fills gaps with clearly labeled stories from earlier in the week. **Show more stories** reveals additional new articles in batches of 24. Use **More like this**, **Less like this**, and **Save** in the article reader.
- **Feed sources** lists refresh results. The app checks feeds at startup and every 30 minutes. **Refresh** requests an immediate check. The reader shows a labeled starter edition before it gets live feed items.
- **Compare coverage** shows other reporting when headline matching finds it. The starter Swiss vote also includes official results and documented party positions.
- When the reader can access the text, it opens the full story in-app. If a publisher returns a preview, requires a subscription, or prevents extraction, the reader labels the available content. Public arXiv PDFs open in the reader. An optional `SEVENNEWS_UNPAYWALL_EMAIL` enables open-access PDF lookups by DOI on supported sites.
- In the private reader, selecting a ScienceDaily headline fetches the article body for personal reading. The article text is fetched on demand.
- Save your library’s access page under **Feed sources → University access**. Open the library from a restricted story and sign in on the university’s site. The public edition saves the link in your browser, and the private reader stores it in its local settings. Your university manages the sign-in session.

The source list is in `sources.json`. The app uses Python's standard library and SQLite, with a browser interface written in HTML, CSS, and JavaScript.

Open **Java** for one easy, medium, and hard problem each day. The 36-problem rotation follows the date in Zurich. Edit the method in `Solution.java` and select **Run tests** to see compiler messages and case results. Drafts are stored in the browser. The [TeaVM compiler](https://github.com/konsoletyper/teavm-javac) loads when you first run a test and runs in a browser worker. Its [license and source details](web/java-runtime-license.txt) accompany the compiler files.

Open **Climate** for Swiss and international climate and environment news. The daily briefing highlights one recent story. The interactive chart changes each Monday in Zurich and uses live data from [Our World in Data](https://ourworldindata.org/faqs#how-can-i-embed-one-of-your-interactive-charts-in-my-website).

## Public GitHub Pages edition

The public edition is scheduled to rebuild from publisher feeds every two hours through GitHub Actions. **Scheduled** opens Feed sources, which shows the last publish time. In repository settings, select **GitHub Actions** as the Pages source, then run **Publish SevenNews** for the first deployment.

To build and preview that edition locally, have `xelatex` on your PATH and run:

```sh
python build_pages.py
python -m http.server 8081 --bind 127.0.0.1 --directory dist
```

Open [localhost:8081](http://localhost:8081/). Topics, saved articles, ratings, and the library link are stored in each browser. Select an arXiv headline for the full abstract and **Read the PDF** to load the paper from arXiv inside SEVEN. The public reader also includes credited [Our World in Data articles](https://ourworldindata.org/faqs#can-i-republish-your-articles-and-other-writing) and selected CC BY Fossil Record papers. It publishes [permitted Heise feed excerpts](https://www.heise.de/news-extern/news.html), [ScienceDaily feed summaries](https://www.sciencedaily.com/terms.htm), and publisher links for other sources. The public newspaper contains original features and openly licensed text. The private reader prepares a personal newspaper with complete accessible publisher articles.

## Read on your phone

Use **In-page reading** on the public homepage for the full articles and papers available there. For a publisher link or preview, **Open private reader on this computer** opens the same story in the Docker edition at localhost:8080.

For private access from anywhere, install [Tailscale](https://tailscale.com/docs/install) on the host and your phone and sign both devices into the same personal Tailscale network.

1. Start the reader on port 8080. In an Administrator terminal on Windows, run `tailscale serve --bg 8080`. Follow the HTTPS setup prompt if it appears, then copy the `https://…ts.net` address shown by [Tailscale Serve](https://tailscale.com/docs/reference/tailscale-cli/serve).
2. Restart the Python app from PowerShell with `SEVENNEWS_ORIGIN` set to that address:

   ```powershell
   $env:SEVENNEWS_ORIGIN = 'https://your-device.your-network.ts.net'
   python sevennews.py
   ```

   For Docker, put `SEVENNEWS_ORIGIN=https://your-device.your-network.ts.net` in `.env` and run `docker compose up --build -d`.

3. Open the HTTPS address on your phone while Tailscale is connected. The host needs to be awake and running the reader.

For access while your PC is off, the same Docker Compose app can run on an [Oracle Cloud Always Free VM](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm). Use an Always Free-eligible instance and persistent volume in the account's home region, install Tailscale on the VM, and follow the same Serve setup from Linux. Keep the reader's port on loopback and access it through your private Tailscale network. Oracle can reclaim idle free instances, and capacity varies by region.
