const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const rooms = new Map();

function generateCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  if (rooms.has(code)) return generateCode();
  return code;
}

function buildRoles(capacity) {
  const roles = ["Imposter"];
  while (roles.length < capacity) roles.push("Crewmate");
  return roles;
}

function getRoomSafe(code) {
  return rooms.get(code?.toUpperCase());
}

io.on("connection", (socket) => {
  socket.on("createRoom", ({ name, capacity }) => {
    name = (name || "").trim();
    capacity = Number(capacity) || 4;
    capacity = Math.min(Math.max(capacity, 4), 8);

    if (!name) return socket.emit("errorMsg", "Enter a name.");
    const code = generateCode();
    const room = {
      hostId: socket.id,
      capacity,
      roles: buildRoles(capacity),
      assigned: new Map(),
      players: new Map(),
      nameSet: new Set()
    };
    rooms.set(code, room);

    socket.join(code);
    room.players.set(socket.id, name);
    room.nameSet.add(name.toLowerCase());
    socket.data.roomCode = code;
    socket.data.name = name;

    socket.emit("roomCreated", { code, capacity, youAreHost: true });
    io.to(code).emit("playerList", Array.from(room.players.values()));
  });

  socket.on("joinRoom", ({ code, name }) => {
    name = (name || "").trim();
    const room = getRoomSafe(code);
    if (!room) return socket.emit("errorMsg", "Room not found.");
    if (!name) return socket.emit("errorMsg", "Enter a name.");
    if (room.players.size >= room.capacity) return socket.emit("errorMsg", "Room is full.");
    if (room.nameSet.has(name.toLowerCase())) return socket.emit("errorMsg", "That name is already taken.");

    socket.join(code);
    room.players.set(socket.id, name);
    room.nameSet.add(name.toLowerCase());
    socket.data.roomCode = code;
    socket.data.name = name;

    socket.emit("joined", { code, capacity: room.capacity, youAreHost: socket.id === room.hostId });
    io.to(code).emit("playerList", Array.from(room.players.values()));
  });

  socket.on("getRole", () => {
    const code = socket.data.roomCode;
    const name = socket.data.name;
    const room = getRoomSafe(code);
    if (!room || !name) return socket.emit("errorMsg", "You are not in a room.");

    if (room.assigned.has(name)) {
      return socket.emit("yourRole", room.assigned.get(name));
    }

    const assignedRoles = Array.from(room.assigned.values());
    const remaining = room.roles.filter((r) => {
      const needed = room.roles.filter(x => x === r).length;
      const have = assignedRoles.filter(x => x === r).length;
      return have < needed;
    });

    if (remaining.length === 0) {
      return socket.emit("errorMsg", "All roles already assigned.");
    }

    const role = remaining[Math.floor(Math.random() * remaining.length)];
    room.assigned.set(name, role);
    socket.emit("yourRole", role);
  });

  socket.on("resetRound", () => {
    const code = socket.data.roomCode;
    const room = getRoomSafe(code);
    if (!room) return;
    if (socket.id !== room.hostId) return socket.emit("errorMsg", "Only the host can reset.");

    room.roles = buildRoles(room.capacity);
    room.assigned.clear();
    io.to(code).emit("roundReset");
  });

  socket.on("disconnect", () => {
    const code = socket.data.roomCode;
    const room = getRoomSafe(code);
    const name = socket.data.name;
    if (!room) return;
    room.players.delete(socket.id);
    if (name) room.nameSet.delete(name.toLowerCase());

    if (socket.id === room.hostId) {
      const [newHostId] = room.players.keys();
      if (newHostId) {
        room.hostId = newHostId;
        io.to(code).emit("hostChanged");
      }
    }

    if (room.players.size === 0) {
      rooms.delete(code);
    } else {
      io.to(code).emit("playerList", Array.from(room.players.values()));
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});
