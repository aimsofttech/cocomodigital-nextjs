/**
 * Admin → Host Unavailability: when each booking host cannot take calls.
 * Separate from Booking Availability (/admin/api/meeting-availability).
 * See controllers/admin/hostUnavailabilityController.js.
 */
const router = require('express').Router();
const ctrl = require('../../controllers/admin/hostUnavailabilityController');
const { protect } = require('../../middleware/auth');

router.get('/', protect, ctrl.list);
router.post('/', protect, ctrl.create);
router.put('/:id', protect, ctrl.update);
router.delete('/:id', protect, ctrl.remove);

module.exports = router;
