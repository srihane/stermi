# Stermi

Terminal de bureau pour Windows et macOS. Rust gère les pseudo-terminaux avec portable-pty et interroge Git. Tauri héberge xterm.js dans la vue web du système.

## Essayer

Sous Windows, lancer Stermi.exe si le binaire de développement est présent. WebView2 et Git doivent être installés pour profiter de toutes les fonctions.

Choisir un profil dans la barre du haut, puis ouvrir le dossier d’un dépôt avec le bouton dossier. Chaque onglet et chaque volet possède son propre shell. Le panneau Git affiche la branche, les changements et les huit derniers commits du dossier ouvert. Il s’actualise toutes les cinq secondes lorsque la fenêtre est active. Un changement de répertoire avec `cd` ne change pas le dossier surveillé. Utiliser le bouton dossier pour changer de dépôt. Les commandes de modification du dépôt se tapent dans le terminal.

| Action | Windows | macOS |
| --- | --- | --- |
| Nouvel onglet | Ctrl Maj T | ⌘ T |
| Diviser en colonnes, jusqu’à trois volets | Ctrl Maj D | ⌘ D |
| Fermer le volet actif | Ctrl Maj W | ⌘ W |
| Rechercher dans la session | Ctrl Maj F | ⌘ F |

Fermer un volet termine le shell associé sans demander confirmation. La croix d’un onglet ferme tous ses volets.

## Développer

Installer Node.js 22.14 ou plus récent, Rust 1.93 ou plus récent et les outils natifs de compilation de la plateforme (MSVC et SDK Windows, ou outils en ligne de commande Xcode). Exécuter depuis la racine du projet.

```sh
npm ci
npm start
```

- `npm test` compile le frontend puis teste le pseudo-terminal et Git dans un dépôt temporaire.
- `npm start -- --smoke` lance le test intégré en mode développement. Il écrit une commande de vérification dans le shell par défaut, attend sa sortie et teste un deuxième volet. Le code de sortie attendu est zéro.
- `npm run package` construit les paquets de distribution sur la plateforme cible. La signature et la notarisation restent à configurer.

Windows propose Windows PowerShell, CMD et Git Bash si détecté. Sur macOS, zsh et bash sont prévus. Seul Windows a été testé.
