# BolRegister — static PWA served by nginx. No secrets, no build step.
FROM nginx:1.27-alpine
COPY index.html manifest.webmanifest sw.js /usr/share/nginx/html/
COPY css /usr/share/nginx/html/css
COPY js /usr/share/nginx/html/js
COPY icons /usr/share/nginx/html/icons
EXPOSE 80
