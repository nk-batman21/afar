# L’app mobile

<sub>[English](../phone-app.md) · [Tiếng Việt](../vi/phone-app.md) · [简体中文](../zh-CN/phone-app.md) · [日本語](../ja/phone-app.md) · [한국어](../ko/phone-app.md) · [Español](../es/phone-app.md) · [Português (Brasil)](../pt-BR/phone-app.md) · [Deutsch](../de/phone-app.md) · **Français**</sub>

L’app Afar s’ouvre dans le navigateur de votre téléphone, de votre tablette ou de votre ordinateur. Scannez le QR code d’association pour l’ouvrir, puis ajoutez-la à l’écran d’accueil si vous le souhaitez. Vous n’avez rien à télécharger depuis une boutique d’applications. Les captures ci-dessous présentent le mode démo avec des données fictives.

## Accueil : toutes les sessions de l’ordinateur

<img src="../media/screens/phone-home.webp" width="300" alt="Accueil de DEV-LAPTOP : un sélecteur d’ordinateur, le filtre Tous les projets, deux sessions dans À traiter et les sessions récentes avec leur environnement. Sous Projets, un champ permet de démarrer une session dans site.">

- En tête de liste, **À traiter** regroupe les sessions qui attendent une autorisation ou une réponse.
- **Récentes** affiche les sessions en cours et les dernières sessions utilisées, avec leur environnement (terminal, Desktop ou VS Code) et leur compte.
- Si vous avez associé plusieurs ordinateurs, touchez leur nom en haut pour passer de l’un à l’autre. Le filtre **Tous les projets** permet de limiter la liste aux projets de votre choix.
- Pour actualiser la liste, tirez-la vers le bas depuis le haut, puis relâchez lorsque le cercle autour du nom de l’ordinateur se ferme. Si vous relâchez plus tôt, la liste revient en place.
- Maintenez le doigt sur une session pour l’épingler, la renommer, l’archiver ou la supprimer. Les épingles sont propres à l’appareil. Pour supprimer une session qui travaille encore ou une conversation toujours ouverte dans un processus Claude Code, terminez-la d’abord sur l’ordinateur. Une fois supprimée, elle disparaît de la liste et des résultats de recherche, même après rechargement.
- Seules les sessions Claude Desktop disposent d’une archive. Avant d’archiver ou de supprimer une session, Desktop demande confirmation sur l’ordinateur. Le téléphone attend votre réponse. Depuis l’accueil, ouvrez **Archivées** et touchez **Restaurer** pour récupérer une session Desktop. Si vous demandez à supprimer la session où s’exécute Afar, Desktop l’archive, car il ne peut pas supprimer la session d’où vient la demande.

<img src="../media/screens/phone-home-dark.webp" width="300" alt="Le même écran d’accueil en thème sombre.">

L’app reprend le thème clair ou sombre du téléphone.

## Suivre une session en direct

<img src="../media/screens/phone-thread.webp" width="300" alt="La session de paiement affiche une modification de code, une migration exécutée et la réponse de Claude en cours de rédaction. Deux tâches sur quatre sont terminées. La zone de saisie indique Opus 5.5, Élevé et Manuel.">

Les réponses s’affichent à mesure que Claude les écrit. Chaque appel d’outil indique ce qu’il a fait. Touchez une étape pour en voir le détail. Vous pouvez consulter les différences pour chaque fichier modifié, suivre la liste des tâches et déplier le raisonnement. Les blocs de code et les tableaux s’affichent comme sur l’ordinateur.

- **Messages précédents.** Remontez dans le fil pour charger jusqu’à 100 messages à la fois, même dans une conversation fermée. Vous gardez votre position de lecture.
- **Recharger le fil.** Une fois au dernier message, faites glisser le fil assez loin vers le haut. Un bref mouvement près de la zone de saisie ne déclenche rien.
- **Écouter une réponse.** Touchez le haut-parleur sous une réponse pour l’entendre dans sa langue, puis touchez-le à nouveau pour arrêter. La lecture ignore les blocs de code et n’utilise que les voix enregistrées sur le téléphone : le texte n’est envoyé nulle part.
- **Erreurs et refus.** Si le tour se termine par une erreur d’API, l’app affiche en rouge la ligne d’erreur de Claude Code avec le type d’erreur, le statut HTTP et les précisions fournies. Une indication apparaît si l’erreur peut se résoudre d’elle-même. Si Claude refuse une demande, l’app en affiche le motif et la catégorie. La notification reprend le même texte. Ces lignes sont visibles en direct uniquement. Elles n’apparaissent plus si vous rechargez le fil ultérieurement.
- **Panneaux.** Comme sur iOS, faites glisser la poignée, le titre ou une zone fixe vers le bas pour fermer un panneau.

## Demandes d’autorisation

<img src="../media/screens/phone-approve.webp" width="300" alt="Le téléphone demande l’autorisation d’exécuter npm run migrate:dev dans ~/code/shop-api. Touchez Yes pour cette exécution, maintenez le deuxième choix pour autoriser aussi les futures commandes migrate:dev dans ce projet, ou choisissez No.">

Lorsque Claude demande à utiliser un outil, le téléphone reprend les choix proposés par Claude Code pour cette demande, dans les mêmes termes et dans le même ordre.

- Touchez **Yes** pour autoriser cet appel une seule fois.
- **Yes, and don't ask again for ...** apparaît lorsque Claude Code propose une règle. L’app applique exactement celle qui est indiquée. Si elle doit être enregistrée dans les réglages de Claude Code pour ce projet ou pour tous les projets, maintenez le doigt sur le choix un court instant pour éviter de l’ajouter par mégarde. Si elle vaut uniquement pour la session en cours, il suffit de la toucher.
- **No, and tell Claude what to do differently** ouvre un champ où préciser votre réponse. Laissez-le vide pour refuser sans commentaire.

Pour un outil qui n’a pas de vue dédiée, comme un outil MCP, les données d’entrée figurent sous son nom. Si un fichier en remplace un autre trop volumineux ou illisible pour être comparé, l’app le précise au lieu de le présenter comme un nouveau fichier. Pour un plan, vous pouvez choisir **Yes, manually approve edits** ou **Tell Claude what to change** sur le téléphone. Pour les autres choix, répondez sur l’ordinateur à la demande de Claude Code.

La demande s’affiche aussi sur l’ordinateur. La première réponse reçue fait foi. Si le téléphone perd sa connexion, rien n’est approuvé et la demande reste affichée dans Claude Code.

## Questions de Claude

<img src="../media/screens/phone-question.webp" width="300" alt="Le mode prudent demande si Claude peut ouvrir pay.example.net avec le profil Personal. L’autorisation pour la session est sélectionnée. Les autres choix sont de toujours autoriser example.net, de refuser pour le moment ou de répondre Autre. Envoyer la réponse confirme le choix.">

Lorsque Claude vous pose une question à choix multiples, choisissez une réponse ou touchez **Autre** pour rédiger la vôtre. Touchez ensuite **Envoyer la réponse**.

## Messages, photos et fichiers

<img src="../media/screens/phone-composer.webp" width="300" alt="Le menu plus au-dessus de la zone de saisie propose Ajouter une photo, Ajouter un fichier (enregistré dans uploads/ dans le dossier du projet) et Commandes /.">
<img src="../media/screens/phone-slash.webp" width="300" alt="La saisie de /rev filtre les commandes pour ne garder que /review et la commande du projet /deploy-preview.">

- Écrivez et envoyez votre message. Il apparaît aussi sur l’ordinateur dans la session.
- Touchez **+** pour prendre une photo, en choisir une dans la photothèque ou joindre un fichier de 25 Mo maximum. Les fichiers sont enregistrés par jour dans `uploads/`, dans le dossier du projet.
- Tapez `/` pour afficher les commandes intégrées utilisables depuis le téléphone, vos commandes et skills personnels ainsi que ceux du projet. Les commandes intégrées qui ouvrent un panneau à fermer au clavier, comme `/usage` (ainsi que `/cost` et `/stats`), `/skill-doctor` ou `/release-notes`, n’y figurent pas. Vous pouvez consulter l’utilisation dans le panneau de la session. Tapez `/plan` seul pour activer le mode Plan, comme depuis le menu des modes.
- Pour rédiger un long message, touchez la poignée en haut de la zone de saisie ou faites-la glisser pour agrandir l’éditeur. Pour le réduire, faites-la glisser vers le bas, touchez-la à nouveau ou envoyez le message.
- Un message envoyé pendant que Claude travaille est mis en file d’attente comme s’il avait été tapé dans le terminal. À partir de Claude Code 2.1.335, il est immédiatement remis à Claude Code. Claude le lit après l’étape en cours. Avec les versions antérieures, l’ordinateur le garde jusqu’à la fin du tour. **Envoyer maintenant** interrompt l’étape en cours et envoie votre message juste après.
- **Modifier** et **Retirer** ne sont disponibles que tant que l’ordinateur retient le message. Une fois le message transmis à Claude Code, il ne peut plus être repris. Après **Retirer**, la bulle indique **Retrait en cours** jusqu’à la confirmation de l’ordinateur. S’il est trop tard, elle vous indique que Claude Code a déjà reçu le message.
- Le bouton d’arrêt interrompt le tour comme la touche Échap dans le terminal. Il met également fin à une commande shell que cet arrêt aurait laissée tourner en arrière-plan. Les commandes lancées dès le départ en arrière-plan continuent de s’exécuter. Vous pouvez les arrêter depuis le panneau [Agents](#agents).

## Modèle, effort et mode d’autorisation

<img src="../media/screens/phone-session-sheet.webp" width="300" alt="Release notes 0.4 utilise Opus 5.5 en mode Manuel avec un effort Élevé. Le mode rapide indique Inconnu. Le contexte atteint 42 %, la limite de 5 heures 83 % et la limite hebdomadaire 31 %. Les dates de réinitialisation figurent sous les barres.">
<img src="../media/screens/phone-model.webp" width="300" alt="Liste des modèles : Par défaut (recommandé) Opus 5.5, Opus 5.5 coché, Fable 5.2, Sonnet 5.5 et Haiku 5.5. Sous Autres modèles figurent Opus 5.5 1M et Opus en mode Plan.">

Touchez le bouton qui résume les réglages au-dessus de la zone de saisie (par exemple **Opus 5.5 · Élevé · Manuel**) pour ouvrir les options de la session.

- **Modèle** reprend la liste de `/model` dans Claude Code : **Par défaut (recommandé)**, les modèles actuels par version et **Autres modèles**.
- **Effort** et **Mode rapide** sont proposés si le modèle les prend en charge. Après un changement de modèle, le niveau d’effort reste vide jusqu’à ce que la prochaine étape indique celui que Claude Code utilise réellement.
- **Mode d’autorisation** offre les mêmes choix que l’ordinateur pour la session. Avec Claude Desktop (Claude Code 2.1.335 ou version ultérieure), vous pouvez choisir tous les modes proposés par Desktop. Pour passer à un mode qui demande moins de confirmations, confirmez d’abord sur le téléphone par déverrouillage ou par appui prolongé, puis approuvez le changement sur l’ordinateur. Dans un terminal, le téléphone peut uniquement activer le mode Plan. Claude Code ne permet pas à un plugin de changer les autres modes d’une session de terminal en cours.
- **Mode rapide** affiche **Inconnu** si l’ordinateur ne peut pas lire le réglage.
- Le panneau affiche l’utilisation du contexte et chaque limite de votre forfait signalée par l’ordinateur. Les intitulés reprennent ceux de la page d’utilisation de Claude, par exemple **5 heures**, **Cette semaine** ou une limite de dépenses. Chaque limite a sa jauge et son échéance : l’heure si elle se réinitialise aujourd’hui, sinon le jour de la semaine. Un compte qui n’a qu’une limite hebdomadaire affiche uniquement celle-ci. Si une session s’arrête parce qu’une limite est atteinte, elle précise la limite et le moment de sa réinitialisation.
- Le panneau propose aussi **Garder l’écran allumé**, **Commandes /**, **Continuer sur un autre compte** ([comptes](accounts.md)) et **Masquer sur les appareils**.

## Nouvelles sessions

<img src="../media/screens/phone-new-session.webp" width="300" alt="Choix du dossier de départ sur DEV-LAPTOP : Choisir un dossier sur DEV-LAPTOP, Nouveau dossier et la liste Projets avec les chemins de site, dev, shop-api, tools, garden et sketchbook.">

Touchez le champ au bas de l’accueil pour ouvrir **Nouvelle session**. Le dossier, le modèle et le mode d’autorisation y sont visibles. Touchez le nom du dossier pour sélectionner un autre projet, parcourir les dossiers de l’ordinateur ou en créer un. Si Claude Desktop et un terminal sont disponibles, vous choisissez où ouvrir la session. Si Claude Code n’a pas encore marqué le dossier comme fiable, il demande d’abord votre accord. Vous pouvez aussi reprendre une conversation fermée sur l’ordinateur.

- Les **photos et fichiers** ajoutés avec **+** accompagnent le premier message. Ils sont enregistrés dans le dossier de la nouvelle session, comme pour les messages suivants.
- **Dossiers où Afar est désactivé.** Si vous lancez une session de terminal dans un dossier où Afar n’est pas activé, le plugin peut être activé pour cette seule session grâce à l’option `--settings` de Claude Code. Afar n’écrit aucun fichier de réglages. Claude Desktop ne propose pas cette option et refuse le démarrage en indiquant pourquoi. Le démarrage est aussi refusé dans un dossier dont les propres réglages désactivent explicitement Afar.
- **Mode d’autorisation.** Le menu reprend les noms et l’ordre de Claude Desktop. Il indique **Auto (Recommandé)** lorsque l’ordinateur le recommande et **Manuel** pour le mode par défaut de Claude Code. Un mode que l’ordinateur ne peut pas lancer d’ici est grisé, avec la raison. Pour un terminal, **Auto** et **Ignorer les autorisations** deviennent disponibles après acceptation dans Claude Code sur l’ordinateur. Claude Desktop ne peut lancer une session que dans un mode au plus aussi permissif que celui de la session où tourne Afar. Il ne peut pas la lancer en mode **Ne pas demander**.

## Agents

<img src="../media/screens/phone-agents.webp" width="300" alt="Le bandeau « 3 agents en cours » surmonte le panneau Agents. Trois tâches y figurent : tester le paiement, trouver le code d’arrondi et consulter la documentation de l’API. La dernière est en arrière-plan. Le type et la durée de chaque tâche sont affichés.">

Lorsque Claude lance des sous-agents, un bandeau en haut de la session indique combien travaillent encore. Touchez-le pour afficher chaque agent, y compris ceux qui tournent en arrière-plan, et consulter ses étapes.

Le même panneau liste aussi les commandes et les tâches de surveillance en arrière-plan. Ouvrez-en une pour lire les dernières lignes de sa sortie. Touchez **Actualiser** pour les rafraîchir ou **Arrêter** pour interrompre la tâche. L’arrêt respecte les autorisations de Claude Code. Le téléphone vous prévient si une règle le refuse ou s’il n’y a rien à afficher. Sur l’écran d’accueil, une deuxième ligne sous le titre d’une session inactive signale les agents ou les commandes qui travaillent encore en arrière-plan.

## Fichiers

<img src="../media/screens/phone-files.webp" width="300" alt="Le panneau Fichiers liste README.md et src/cart.ts sous Modifiés par Claude, puis les dossiers docs et src sous Tous les fichiers. Il contient le champ Rechercher par nom et rappelle que les fichiers envoyés sont enregistrés dans uploads/, par jour.">

Le bouton en forme de dossier, en haut de la session, ouvre **Fichiers**. Vous y trouvez d’abord les fichiers modifiés par Claude, puis tout le dossier du projet, avec une recherche par nom.

## Chrome dans une session

<img src="../media/screens/phone-chrome.webp" width="300" alt="Claude indique qu’il utilise le profil Chrome Work. Les étapes dépliées montrent l’ouverture de la page des tarifs, les captures des tarifs mensuels et annuels et le clic sur le tarif annuel.">

Une fois [Chrome connecté](chrome.md), chaque action dans le navigateur et ses captures d’écran apparaissent dans la session.

## Dans un navigateur de bureau

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../media/screens/desktop-dark.webp">
  <img src="../media/screens/desktop-light.webp" width="100%" alt="Vue de bureau : la barre latérale propose Nouvelle session, Rechercher une session (Ctrl K) et les sessions par projet. Au centre, une commande attend une autorisation avec l’indication « Tapez un numéro pour choisir, puis Entrée ». À droite, le panneau Environnement regroupe Cet ordinateur, Contexte et limites, Liste de tâches, Résultats et Session.">
</picture>

Sur grand écran, l’app s’organise ainsi :

- La **barre latérale** regroupe les sessions par projet et propose **Nouvelle session** et **Rechercher une session** (Ctrl K).
- Au centre, la session ouverte. Pour répondre à une demande d’autorisation, tapez le numéro du choix, puis appuyez sur Entrée.
- À droite, le panneau **Environnement** présente l’ordinateur, le contexte et les limites, la liste de tâches, les résultats et les actions de session. Vous pouvez aussi ouvrir **Fichiers**.
- Survolez une session et cliquez sur **…** pour l’épingler, la renommer, l’archiver ou la supprimer. Pour actualiser, utilisez le bouton en haut ou le raccourci Alt+R (⌥+R sur Mac).
- Comme le panneau de la session, le menu du compte affiche la jauge de chaque limite et son jour de réinitialisation.

Pour associer un navigateur, utilisez `/afar pair link` ou ouvrez le lien sous le QR code dans le panneau `/afar`.

## Notifications

Afar vous prévient lorsque Claude attend une décision ou a terminé, sauf si vous utilisez déjà l’ordinateur. Les notifications nécessitent HTTPS et sont indisponibles avec un relais en HTTP simple. Sur iPhone, elles fonctionnent uniquement dans l’app ajoutée à l’écran d’accueil, à partir d’iOS 16.4. L’écran verrouillé affiche un texte générique, sauf si vous activez les détails dans les paramètres de l’app.

## Verrouillage de l’app

Activez le verrouillage de l’app juste après l’association ou plus tard dans les paramètres. Si vous rouvrez Afar après cinq minutes d’absence, il vous demande alors de vous identifier avec Face ID, votre empreinte ou le code de l’appareil.

## Langue

L’app utilise la langue du téléphone, sauf si vous en choisissez une dans les paramètres : English, Tiếng Việt, 简体中文, 日本語, 한국어, Español, Português (Brasil), Deutsch ou Français.

## Plusieurs ordinateurs et appareils

Vous pouvez associer un téléphone à plusieurs ordinateurs et passer de l’un à l’autre depuis l’accueil. Pour en ajouter un, touchez **Associer un autre ordinateur** dans les paramètres de l’app et scannez le QR code de `/afar` sur cet ordinateur. Il rejoint l’app que vous utilisez déjà, même s’il a son propre relais et sa propre adresse. Un même ordinateur peut aussi être associé à plusieurs téléphones et navigateurs. L’ordinateur affiche la dernière connexion de chaque appareil. Vous pouvez rompre une association depuis l’un ou l’autre appareil. Un appareil inutilisé pendant 30 jours est retiré automatiquement.

## « N’est plus jumelé »

Si l’ordinateur a retiré cet appareil ou que son association a été réinitialisée, l’app affiche **N’est plus jumelé**. Touchez **Jumeler à nouveau**, puis scannez un nouveau QR code depuis `/afar` sur l’ordinateur.
