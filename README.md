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

## Serveurs SSH

Clique sur **SSH**, donne un nom au serveur et saisis une adresse ou un alias OpenSSH. Laisse utilisateur et port vides pour utiliser ta configuration SSH. Après enregistrement, clique sur le nom pour ouvrir une session dans un nouvel onglet. Modifier ou supprimer un favori ne ferme pas les connexions existantes.

Les favoris restent sur cet ordinateur. Stermi utilise le client OpenSSH installé et ne conserve ni mots de passe ni clés privées. Le panneau Git local est suspendu dans les onglets SSH.

## Créer les installateurs avec GitHub Actions

1. Dans [Actions](https://github.com/srihane/stermi/actions/workflows/build.yml), sélectionner **Build Stermi**, puis **Run workflow** sur la branche `main`.
2. Ouvrir l’exécution et attendre la fin de la compilation pour la plateforme voulue.
3. Dans **Artifacts**, télécharger et décompresser l’archive correspondante. Les archives sont conservées 30 jours.

| Archive | Installation |
| --- | --- |
| Stermi-Windows-x64 | Exécuter le fichier `-setup.exe` et suivre l’assistant NSIS. |
| Stermi-macOS-universal | Ouvrir le fichier `.pkg` pour installer Stermi dans Applications sur Mac Intel ou Apple Silicon. |

Ces installateurs de test ne sont pas signés avec un certificat de distribution. Le paquet macOS n’est pas notarié. Les systèmes peuvent afficher un avertissement ou bloquer l’installation.

Le workflow **Release Stermi** se lance manuellement sur `main`. Il recompile les deux installateurs et crée un brouillon dans Releases à partir de la version de `src-tauri/tauri.conf.json`. Vérifie les fichiers avant de publier le brouillon. Utilise une version inédite pour chaque release.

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
