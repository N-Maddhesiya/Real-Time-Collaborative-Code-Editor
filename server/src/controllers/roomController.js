const { nanoid } = require('nanoid');
const Room = require('../models/Room');

async function createRoom(req, res) {
  try {
    const { title, language } = req.body;
    const room = await Room.create({
      roomId: nanoid(10),
      title: title || 'Untitled room',
      language: language || 'javascript',
      owner: req.user.id,
      collaborators: [req.user.id],
      content: '',
      version: 0,
    });
    return res.status(201).json({ room });
  } catch (err) {
    console.error('[room.create]', err);
    return res.status(500).json({ message: 'Failed to create room' });
  }
}

async function listMyRooms(req, res) {
  try {
    const rooms = await Room.find({
      $or: [{ owner: req.user.id }, { collaborators: req.user.id }],
    })
      .select('-content') // don't ship full doc bodies to the dashboard list
      .sort({ updatedAt: -1 })
      .populate('owner', 'name email');
    return res.json({ rooms });
  } catch (err) {
    console.error('[room.list]', err);
    return res.status(500).json({ message: 'Failed to list rooms' });
  }
}

async function getRoom(req, res) {
  try {
    const room = await Room.findOne({ roomId: req.params.roomId }).populate(
      'owner',
      'name email'
    );
    if (!room) return res.status(404).json({ message: 'Room not found' });

    const alreadyIn = room.collaborators.some((c) => c.toString() === req.user.id);
    if (!alreadyIn) {
      room.collaborators.push(req.user.id);
      await room.save();
    }

    return res.json({ room });
  } catch (err) {
    console.error('[room.get]', err);
    return res.status(500).json({ message: 'Failed to fetch room' });
  }
}

async function deleteRoom(req, res) {
  try {
    const room = await Room.findOne({ roomId: req.params.roomId });
    if (!room) return res.status(404).json({ message: 'Room not found' });

    if (room.owner.toString() !== req.user.id) {
      return res.status(403).json({ message: 'Only the room owner can delete this room' });
    }

    await room.deleteOne();
    return res.json({ message: 'Room deleted' });
  } catch (err) {
    console.error('[room.delete]', err);
    return res.status(500).json({ message: 'Failed to delete room' });
  }
}

module.exports = { createRoom, listMyRooms, getRoom, deleteRoom };
