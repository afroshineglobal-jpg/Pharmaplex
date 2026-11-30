# Shared by both layouts: the API, live updates, signed file URLs, health.
# Included inside each server block.

location /api/ {
    proxy_pass http://api:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $http_x_real_ip;
    proxy_set_header X-Forwarded-For $http_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $http_x_forwarded_proto;
    proxy_set_header X-Request-Id $http_x_request_id;
    proxy_read_timeout 60s;
    client_max_body_size 12m;   # prescription photos and PDFs up to 10 MB
}

# Existing live dashboard stream: pass each event straight through.
location = /api/events {
    proxy_pass http://api:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_buffering off;
    proxy_read_timeout 1h;
    add_header X-Accel-Buffering no always;
}

location /socket.io/ {
    proxy_pass http://api:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 1h;
}

# Container probes of the API are not public.
location /health/ { return 404; }

location = /gateway-health {
    access_log off;
    default_type application/json;
    return 200 '{"status":"live"}';
}
