export default function Home() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 680, margin: "48px auto", padding: "0 20px", lineHeight: 1.6 }}>
      <h1>Shared Blacklist</h1>
      <p>
        Serveur de la liste noire partagée entre amis pour <strong>WoW Forever</strong>. Il n&apos;a pas de pages à
        visiter : l&apos;add-on et l&apos;application compagnon s&apos;en servent.
      </p>
      <p>
        Server of the friends-only shared blacklist for <strong>WoW Forever</strong>. There is nothing to browse here:
        the add-on and the companion app use it.
      </p>
      <p style={{ color: "#666", fontSize: 14 }}>
        Données stockées : uniquement des données de jeu (nom du personnage, nom de famille, type de serveur, faction,
        classe, niveau, guilde, catégorie, note courte, date, captures d&apos;écran du jeu).
      </p>
    </main>
  );
}
