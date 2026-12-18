# Stermi

Terminal de bureau pour Windows et macOS. Rust gère les pseudo-terminaux avec portable-pty et interroge Git. Tauri héberge xterm.js dans la vue web du système.

## Essayer

Sous Windows, lancer `Stermi.exe` ou l’installateur NSIS. Prévoir WebView2, Git et OpenSSH. Pour les connexions OAuth, installer Git Credential Manager. Sur macOS, vérifier que les outils sont accessibles aussi depuis une application ouverte dans le Finder.

## Retrouver son espace

Un double-clic renomme un onglet. Le clic droit permet aussi de l’épingler, le dupliquer, le colorer ou le diviser. Glisser les onglets pour changer leur ordre. Le dernier shell choisi devient le profil par défaut. Les préférences, dans la barre latérale, permettent de régler le thème du terminal, la police, le curseur et la restauration.

Les onglets, les dossiers, les volets, leurs profils et l’onglet actif sont mémorisés localement. À la réouverture, les shells locaux redémarrent. Les processus, sorties et commandes en cours ne sont pas restaurés. Les onglets SSH et SFTP attendent un clic sur **Reconnecter**. Le bouton **Espaces de travail** sauvegarde une disposition sous un nom et permet de la rouvrir sans fermer les autres onglets.

| Action | Windows | macOS |
| --- | --- | --- |
| Nouvel onglet | Ctrl Maj T | ⌘ T |
| Diviser en colonnes, jusqu’à trois volets | Ctrl Maj D | ⌘ D |
| Fermer le volet actif | Ctrl Maj W | ⌘ W |
| Rechercher dans la session | Ctrl Maj F | ⌘ F |
| Palette de commandes | Ctrl Maj P | ⌘ P |
| Espaces de travail | Ctrl Maj H | ⌘ H |
| Rouvrir un onglet | Ctrl Maj R | ⌘ R |
| Taille du texte | Ctrl + molette | ⌘ + molette |

La palette suggère des commandes, branches et chemins. Flèches pour naviguer, Tab pour compléter et Entrée pour insérer sans exécuter. Son historique est facultatif. Les favoris et l’historique activé sont enregistrés en clair localement. Ne pas y saisir de secrets. L’historique propre à chaque shell reste indépendant.

Fermer un volet termine le shell associé sans demander confirmation. La croix d’un onglet ferme tous ses volets.

## Dépôts et comptes

Utiliser l’icône de compte à gauche pour GitHub ou GitLab.com. Git Credential Manager peut réutiliser un compte déjà connecté. Le mode GitHub par code prépare la commande à valider dans un shell local. Les connexions SSH des dépôts utilisent OpenSSH.

Le panneau Git suit le dossier des shells locaux intégrés. Les invites personnalisées peuvent remplacer le signal de changement de dossier. Le panneau ne suit pas le dossier interne à WSL ni aux sessions distantes. Cliquer sur la branche pour changer de branche ou en créer une, sur un fichier pour ses différences, sur + ou − pour modifier l’index. Le commit utilise tout l’index. Pull est limité aux avances rapides. Le bouton **Cloner un dépôt** accepte les URL HTTPS et SSH de github.com et gitlab.com.

## Serveurs SSH

Clique sur **SSH**, donne un nom au serveur et saisis une adresse ou un alias OpenSSH. Laisse utilisateur et port vides pour utiliser ta configuration SSH. Après enregistrement, clique sur le nom pour ouvrir une session dans un nouvel onglet. Modifier ou supprimer un favori ne ferme pas les connexions existantes.

**Tester la connexion** ne sauvegarde rien. Le test utilise OpenSSH en mode non interactif avec contrôle strict de la clé hôte et un délai de dix secondes. Il demande au serveur d’exécuter `exit 0`. Un serveur réservé au SFTP ou exigeant une interaction peut refuser ce test. Utilise **Ouvrir sans enregistrer** pour vérifier une empreinte et saisir un mot de passe si nécessaire. Pour un transfert, ouvre **SFTP** depuis le favori et utilise les commandes du client OpenSSH.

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

### Mises à jour signées

Stermi interroge le fichier `latest.json` de la dernière release stable publique au démarrage puis toutes les six heures. Dans **Préférences**, on peut désactiver la vérification automatique ou vérifier manuellement. Sans mise à jour, la barre du bas reste inchangée. Le bouton **Mettre à jour** propose une confirmation avant de télécharger et de vérifier le paquet. Le redémarrage interrompt les processus actifs. Les versions antérieures à 0.2.1 doivent être remplacées manuellement une première fois.

Pour publier une nouvelle version, aligner les versions de Tauri, Cargo et npm ainsi que les fichiers de verrouillage. Utiliser un nouveau tag `vX.Y.Z`. La clé publique est intégrée dans `src-tauri/tauri.conf.json`. Conserver une sauvegarde sécurisée de la paire de clés hors du dépôt. Ne jamais ajouter la clé privée au dépôt ou à la release.

- **Signature locale**. Décompresser les artefacts Stermi-Windows-x64, Stermi-macOS-universal et Stermi-updater-macOS du même build dans `installers/` à la racine du projet. Exécuter `npm run sign:updates` sur la machine de signature. La commande utilise par défaut `~/.tauri/stermi/updater.key` et le fichier public associé. Ajouter les fichiers `.exe`, `.app.tar.gz`, `.sig` et `latest.json` au brouillon GitHub correspondant, en conservant aussi le `.pkg` pour les installations manuelles.
- **Signature dans Actions**. Si les secrets `TAURI_SIGNING_PRIVATE_KEY` et, le cas échéant, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` sont configurés, **Release Stermi** prépare automatiquement le manifeste et les signatures. Sans clé, le brouillon contient uniquement les installateurs manuels.

Avant publication, vérifier les noms et la version des fichiers. Les builds Actions et les brouillons ne déclenchent aucune mise à jour. La signature de mise à jour Tauri est indépendante de la signature Windows Authenticode et de la notarisation Apple.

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
