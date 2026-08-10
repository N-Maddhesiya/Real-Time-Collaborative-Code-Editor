const express = require('express');
const { createRoom, listMyRooms, getRoom, deleteRoom } = require('../controllers/roomController');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

router.post('/', createRoom);
router.get('/', listMyRooms);
router.get('/:roomId', getRoom);
router.delete('/:roomId', deleteRoom);

module.exports = router;
