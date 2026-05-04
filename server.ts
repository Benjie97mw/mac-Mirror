import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"]
    }
  });

  const PORT = 3000;

  // Track sessions
  const sessions = new Map<string, { hostId: string; viewers: Set<string> }>();

  io.on("connection", (socket) => {
    console.log("User connected:", socket.id);

    socket.on("create-session", (sessionId: string) => {
      sessions.set(sessionId, { hostId: socket.id, viewers: new Set() });
      socket.join(sessionId);
      console.log(`Session created: ${sessionId} by host ${socket.id}`);
    });

    socket.on("join-session", (sessionId: string) => {
      if (sessions.has(sessionId)) {
        const session = sessions.get(sessionId)!;
        session.viewers.add(socket.id);
        socket.join(sessionId);
        // Notify host that a viewer joined
        socket.to(session.hostId).emit("viewer-joined", socket.id);
        console.log(`Viewer ${socket.id} joined session ${sessionId}`);
      } else {
        socket.emit("error", "Session not found");
      }
    });

    // WebRTC Signaling
    socket.on("offer", ({ to, offer }) => {
      socket.to(to).emit("offer", { from: socket.id, offer });
    });

    socket.on("answer", ({ to, answer }) => {
      socket.to(to).emit("answer", { from: socket.id, answer });
    });

    socket.on("ice-candidate", ({ to, candidate }) => {
      socket.to(to).emit("ice-candidate", { from: socket.id, candidate });
    });

    socket.on("disconnect", () => {
      console.log("User disconnected:", socket.id);
      // Clean up sessions where this user was the host
      for (const [sessionId, session] of sessions.entries()) {
        if (session.hostId === socket.id) {
          io.to(sessionId).emit("session-closed");
          sessions.delete(sessionId);
        } else {
          session.viewers.delete(socket.id);
        }
      }
    });
  });

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
