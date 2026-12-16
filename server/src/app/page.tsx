import { readFileSync } from "node:fs";
import path from "node:path";
import { installerInfo } from "@/lib/desktop-release";

export const dynamic = "force-static";
export const revalidate = 600;

type ExeInfo = { version: string; size: number; sha256: string; builtAt: string };

const ADDON_REPO = "https://github.com/NicolasMarafetti/SharedBlacklist";

function exeInfo(): ExeInfo | null {
  try {
    return JSON.parse(readFileSync(path.join(process.cwd(), "public", "SharedBlacklist.json"), "utf8"));
  } catch {
    return null;
  }
}

function frenchDate(iso: string) {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
}

export default async function Home() {
  const exe = exeInfo();
  const setup = await installerInfo();

  return (
    <main>
      <header className="hero">
        <p className="eyebrow">Add-on pour WoW Forever</p>
        <h1>Shared Blacklist</h1>
        <p className="lead">
          Une liste noire commune à tous les joueurs : signale un ninja-looteur, un joueur toxique ou un arnaqueur, et
          les autres joueurs sont prévenus quand il rejoint leur groupe.
        </p>

        <div className="downloads">
          <div className="download">
            <a className="button" href="/SharedBlacklist.zip" download>
              Télécharger l&apos;add-on
            </a>
            <p className="meta">Fichier .zip · toujours la dernière version</p>
          </div>
          <div className="download">
            {setup ? (
              <>
                <a className="button" href="/SharedBlacklist-Setup.exe">
                  Télécharger l&apos;application Windows
                </a>
                <p className="meta">
                  Installeur · version {setup.version} · {(setup.size / 1048576).toFixed(0)} Mo ·{" "}
                  {frenchDate(setup.builtAt)}
                </p>
              </>
            ) : exe ? (
              <>
                <a className="button" href="/SharedBlacklist.exe" download>
                  Télécharger l&apos;application Windows
                </a>
                <p className="meta">
                  SharedBlacklist.exe · version {exe.version} · {(exe.size / 1048576).toFixed(0)} Mo ·{" "}
                  {frenchDate(exe.builtAt)}
                </p>
              </>
            ) : (
              <p className="meta">L&apos;application est en cours de préparation, reviens dans quelques minutes.</p>
            )}
          </div>
        </div>
      </header>

      <section>
        <h2>Installation</h2>
        <ol className="steps">
          <li>
            <h3>Installe l&apos;add-on</h3>
            <p>
              Décompresse le .zip dans <code>World of Warcraft\_forever_\Interface\AddOns\</code> : tu dois obtenir le
              dossier <code>AddOns\SharedBlacklist</code>. Pour une mise à jour, retélécharge-le et remplace le dossier.
              Le code est sur <a href={ADDON_REPO}>GitHub</a>.
            </p>
          </li>
          <li>
            <h3>Installe l&apos;application</h3>
            <p>
              Double-clique sur <code>SharedBlacklist-Setup.exe</code> : elle s&apos;installe et s&apos;ouvre toute
              seule. La première fois, elle trouve le dossier du jeu et s&apos;inscrit : pas de compte, pas de code.
            </p>
          </li>
          <li>
            <h3>Joue, elle veille</h3>
            <p>
              Elle se range près de l&apos;horloge et peut se lancer avec Windows. Dans sa fenêtre : la liste
              commune, les preuves de chaque signalement (jets de dés, captures). En jeu, la liste se met à jour à la
              connexion ou avec <code>/reload</code>. Vérifie dans la liste des add-ons que{" "}
              <em>Shared Blacklist (data)</em> est coché.
            </p>
          </li>
        </ol>
      </section>

      <section>
        <h2>Une seule liste pour tous</h2>
        <p>
          Tous ceux qui ont l&apos;application partagent la même liste. Pour que personne ne puisse salir quelqu&apos;un
          tout seul, un joueur n&apos;apparaît chez les autres que s&apos;il a été signalé par <strong>deux joueurs
          différents</strong>, ou si l&apos;add-on a repéré un jet anormal (les jets de l&apos;objet sont joints en
          preuve). Tes propres signalements, tu les vois toujours.
        </p>
      </section>

      <section className="note">
        <h2>« Windows a protégé votre ordinateur »</h2>
        <p>
          L&apos;application n&apos;est pas signée par un éditeur payant, donc Windows peut afficher cet avertissement. Clique
          sur <em>Informations complémentaires</em>, puis <em>Exécuter quand même</em>.
        </p>
        {setup && (
          <p className="hash">
            Empreinte SHA-256 de l&apos;installeur : <code>{setup.sha256}</code>
          </p>
        )}
        {setup && exe && (
          <p className="hash">
            Sans installation, en ligne de commande : <a href="/SharedBlacklist.exe">SharedBlacklist.exe</a> (version{" "}
            {exe.version}, empreinte <code>{exe.sha256}</code>).
          </p>
        )}
      </section>

      <section>
        <h2>Ce que fait l&apos;application, et rien d&apos;autre</h2>
        <ul className="facts">
          <li>Elle lit les données de l&apos;add-on Shared Blacklist dans le dossier du jeu.</li>
          <li>
            Elle écrit uniquement dans <code>Interface\AddOns\SharedBlacklist_Data</code>.
          </li>
          <li>Elle envoie les captures d&apos;écran que tu as jointes à un signalement.</li>
          <li>Elle ne demande jamais tes identifiants Battle.net et n&apos;agit jamais à ta place en jeu.</li>
        </ul>
        <p className="small">
          Données stockées : uniquement des données de jeu (prénom et nom du personnage, type de serveur, faction,
          classe, niveau, guilde, catégorie, note courte, date, jets de dés, captures d&apos;écran du jeu).
        </p>
      </section>

      <footer>
        <p lang="en">
          Shared Blacklist is one blacklist shared by all players of WoW Forever. Download the add-on and the Windows
          companion app above; the app signs itself up, no account or code. A player shows up for others once two
          different players reported them. Free, no Battle.net credentials, game data only.
        </p>
      </footer>
    </main>
  );
}
