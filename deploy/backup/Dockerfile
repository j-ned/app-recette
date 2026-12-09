# syntax=docker/dockerfile:1.7

# Sauvegarde de la base : mêmes outils clients que le serveur (postgres:18), curl pour l'envoi signé
# vers le bucket, gpg pour le chiffrement. Contexte de build : ce dossier.
FROM postgres:18-alpine

# `gosu` sert au point d'entrée de l'image postgres pour quitter root : ici le conteneur démarre
# déjà sans privilège et ne l'appelle jamais. Retiré, il n'est plus un binaire à tenir à jour.
RUN apk add --no-cache curl gnupg && rm /usr/local/bin/gosu

COPY --chmod=0555 backup.sh /usr/local/bin/backup.sh

# Utilisateur sans privilège de l'image.
USER postgres

ENTRYPOINT ["/usr/local/bin/backup.sh"]
CMD ["loop"]
